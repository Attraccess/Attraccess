// The printer on Attractap readers: progress for everybody, a tile with a screen for the signed-in person. Nothing on a
// signed-out reader names a file or a person.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  READER_UI_BACK_ACTION,
  READER_UI_SLOTS,
  supportsReaderDetailsTexts,
  supportsReaderScreens,
  type PluginContext,
  type ReaderSlotContribution,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiContext,
  type ReaderUiNode,
} from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterControl, type ControlAction } from '../control/control.service';
import { failureText, PrinterFailure } from '../control/failure';
import { suggestedMapping } from '../control/materials';
import { isStarting } from '../control/starting';
import { PrinterFiles } from '../files/file.service';
import { platesOf } from '../files/plates-of';
import { isActive } from '../drivers/contract';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrinterRow } from '../storage';
import { publishReaderServices } from './runtime';
import { cancelScreen, fileScreen, filesScreen, mainScreen, messageScreen } from './screens';
import { duration, stateText, text, type Lang } from './texts';

/** The host waits 4 s for an answer: slower work goes on and reports on the next tap. */
const ANSWER_BUDGET_MS = 2500;
/** A reader is told about new progress at most this often. */
const INVALIDATE_MS = 10_000;
/** A late outcome is no news any more after this. */
const NOTICE_MS = 10 * 60_000;

/** A late outcome belongs to the printer it was sent to, not to whichever tile is opened next. */
const noticeKey = (ctx: ReaderUiActionContext, printerId: number) => `${ctx.readerId}:${ctx.userId}:${printerId}`;

@Injectable()
export class PrinterReader implements OnModuleInit, OnModuleDestroy {
  private stop: (() => void) | null = null;
  private readonly lastInvalidated = new Map<number, number>();
  private readonly trailing = new Map<number, NodeJS.Timeout>();
  invalidateMs = INVALIDATE_MS;
  /** Outcome of work that took longer than an answer may, by reader and person. */
  private readonly notices = new Map<string, { key: 'sent' | 'done'; failure?: PrinterFailure; at: number }>();
  answerBudgetMs = ANSWER_BUDGET_MS;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    publishReaderServices({ slots: (ctx) => this.slots(ctx), action: (ctx) => this.action(ctx) });
    this.stop = this.connections.subscribe(({ printerId, previous, snapshot }) => {
      const changed = previous.state !== snapshot.state || previous.online !== snapshot.online;
      if (changed || previous.progress !== snapshot.progress) this.invalidate(printerId, changed);
    });
  }

  onModuleDestroy(): void {
    publishReaderServices(null);
    this.stop?.();
    this.trailing.forEach(clearTimeout);
    this.trailing.clear();
  }

  private invalidate(printerId: number, now: boolean): void {
    const at = this.clock().getTime();
    const wait = (this.lastInvalidated.get(printerId) ?? 0) + this.invalidateMs - at;
    if (!now && wait > 0) {
      // The last change of a burst must still arrive.
      if (this.trailing.has(printerId)) return;
      const timer = setTimeout(() => this.invalidate(printerId, true), wait);
      timer.unref();
      this.trailing.set(printerId, timer);
      return;
    }
    clearTimeout(this.trailing.get(printerId));
    this.trailing.delete(printerId);
    this.lastInvalidated.set(printerId, at);
    this.store
      .get(printerId)
      .then((printer) => {
        if (printer?.resourceId) this.context.readerUi?.invalidate({ resourceId: printer.resourceId });
      })
      .catch((error) => this.context.logger.warn?.(`The readers were not told about printer ${printerId}: ${error}`));
  }

  async slots(ctx: ReaderUiContext): Promise<ReaderSlotContribution[]> {
    const printer = await this.store.byResource(ctx.resourceId);
    if (!printer) return [];
    const snapshot = this.connections.snapshot(printer.id);
    const lang: Lang = ctx.language;
    const contributions: ReaderSlotContribution[] = [];
    if (snapshot.online && isActive(snapshot.state)) {
      const percent = snapshot.progress === null ? '' : `${snapshot.progress} %`;
      const left = snapshot.remainingSeconds === null ? null : duration(snapshot.remainingSeconds);
      const paused = snapshot.state === 'paused' ? stateText(lang, 'paused', true) : null;
      const short = [paused, percent, left].filter(Boolean).join(' · ') || stateText(lang, snapshot.state, true);
      const long = [stateText(lang, snapshot.state, true), percent, left && text(lang, 'timeLeft', { t: left })]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 80);
      // The host sends a contribution again when anything in it differs, so the time moves in whole minutes.
      const expiresAt = new Date((Math.floor(this.clock().getTime() / 60_000) + 2) * 60_000);
      contributions.push({
        slotId: READER_UI_SLOTS.RESOURCE_LIST_ROW_STATUS,
        key: 'print',
        tree: { t: 'text', text: short.slice(0, 24) },
        expiresAt,
      });
      if (supportsReaderDetailsTexts(ctx.capabilities))
        contributions.push({
          slotId: READER_UI_SLOTS.RESOURCE_DETAILS_CARD,
          key: 'print',
          tree: { t: 'text', text: long },
          expiresAt,
        });
      else {
        const nodes: ReaderUiNode[] = [
          ...(snapshot.progress === null ? [] : [{ t: 'progress', value: snapshot.progress } as ReaderUiNode]),
          { t: 'text', text: long, style: 'small' },
        ];
        contributions.push({
          slotId: ctx.sessionActive ? READER_UI_SLOTS.RESOURCE_DETAILS_SESSION : READER_UI_SLOTS.RESOURCE_DETAILS_BODY,
          key: 'print',
          tree: { t: 'col', gap: 4, c: nodes },
          expiresAt,
          fallback: { text: short },
        });
      }
    }
    if (ctx.userId !== undefined && supportsReaderScreens(ctx.capabilities))
      contributions.push({
        slotId: READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS,
        key: 'printer',
        tree: {
          t: 'button',
          id: 'main',
          text: text(lang, 'tile'),
          variant: 'secondary',
          caption: stateText(lang, snapshot.state, snapshot.online),
          chevron: true,
        },
      });
    return contributions;
  }

  async action(ctx: ReaderUiActionContext): Promise<ReaderUiActionResult> {
    const lang = ctx.language;
    const printer = await this.store.byResource(ctx.resourceId);
    if (!printer) return { close: true };
    try {
      return await this.handle(ctx, printer);
    } catch (error) {
      if (!(error instanceof PrinterFailure)) throw error;
      return { screen: messageScreen(lang, failureText(error.code)[lang]) };
    }
  }

  private async handle(ctx: ReaderUiActionContext, printer: PrinterRow): Promise<ReaderUiActionResult> {
    const lang = ctx.language;
    const actor = { id: ctx.userId, viaReader: true };
    const state = (ctx.screen?.state ?? {}) as { page?: number; fileId?: number; bed?: boolean };
    const back = ctx.actionId === READER_UI_BACK_ACTION;
    const action = back ? (ctx.screen?.key === 'file' ? 'files' : 'main') : ctx.actionId;
    switch (action) {
      case 'ask-cancel':
        return { screen: cancelScreen(lang) };
      case 'pause':
      case 'resume':
      case 'cancel':
      case 'light':
        return this.withinBudget(
          ctx,
          printer.id,
          this.control.command(actor, printer, action as ControlAction),
          'done',
          () => this.main(ctx, printer),
        );
      case 'files':
        return { screen: filesScreen(lang, await this.ownFiles(actor, printer), back ? (state.page ?? 0) : 0) };
      case 'page':
        return { screen: filesScreen(lang, await this.ownFiles(actor, printer), ctx.value ?? 0) };
      case 'file':
        return this.file(ctx, printer, ctx.value ?? 0, false, state.page ?? 0);
      case 'bed':
        return this.file(ctx, printer, state.fileId ?? 0, true, state.page ?? 0);
      case 'start': {
        if (!state.bed || !state.fileId) return this.main(ctx, printer);
        const work = this.control.start(actor, printer, { fileId: state.fileId, bedConfirmed: true });
        return this.withinBudget(ctx, printer.id, work, 'sent', async () => ({
          screen: messageScreen(lang, text(lang, 'sent')),
        }));
      }
      default:
        return this.main(ctx, printer);
    }
  }

  /** Only the person's own files are offered here, also to managers. */
  private async ownFiles(actor: { id: number }, printer: PrinterRow) {
    const rights = await this.control.rightsOf({ ...actor, viaReader: true }, printer);
    if (!rights.start) throw new PrinterFailure(rights.hasSession ? 'not_allowed' : 'no_session');
    const offered = await this.files.list(printer, actor.id);
    return offered.flatMap(({ file, outdated }) => (outdated ? [] : [file]));
  }

  private async file(
    ctx: ReaderUiActionContext,
    printer: PrinterRow,
    fileId: number,
    bedConfirmed: boolean,
    page: number,
  ): Promise<ReaderUiActionResult> {
    await this.ownFiles({ id: ctx.userId }, printer);
    const { file, outdated } = await this.files.toStart(printer, fileId, ctx.userId);
    if (outdated) throw new PrinterFailure('file_outdated');
    const snapshot = this.connections.snapshot(printer.id);
    const plates = platesOf(file);
    const needsWeb =
      plates.length > 1 ||
      (snapshot.capabilities.has('materials') &&
        snapshot.materials.length > 0 &&
        suggestedMapping(file.slotMapping, plates[0]?.filaments ?? [], snapshot.materials) === null);
    return { screen: fileScreen(ctx.language, file, needsWeb, bedConfirmed && !needsWeb, page) };
  }

  private async main(ctx: ReaderUiActionContext, printer: PrinterRow): Promise<ReaderUiActionResult> {
    const rights = await this.control.rightsOf({ id: ctx.userId, viaReader: true }, printer);
    const key = noticeKey(ctx, printer.id);
    const stored = this.notices.get(key);
    this.notices.delete(key);
    const late = stored && this.clock().getTime() - stored.at < NOTICE_MS ? stored : null;
    const notice = late
      ? late.failure
        ? failureText(late.failure.code)[ctx.language]
        : text(ctx.language, late.key)
      : null;
    return {
      screen: mainScreen(ctx.language, printer, this.connections.snapshot(printer.id), rights, {
        notice,
        starting: isStarting(printer, this.clock()),
      }),
    };
  }

  /** Waits for `work` up to the answer budget; slower work goes on and its outcome shows on the next tap. */
  private async withinBudget(
    ctx: ReaderUiActionContext,
    printerId: number,
    work: Promise<void>,
    outcome: 'sent' | 'done',
    then: () => Promise<ReaderUiActionResult>,
  ): Promise<ReaderUiActionResult> {
    const key = noticeKey(ctx, printerId);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), this.answerBudgetMs);
    });
    try {
      const result = await Promise.race([work.then(() => 'done' as const), late]);
      if (result === 'done') return then();
    } finally {
      clearTimeout(timer);
    }
    void work.then(
      () => this.notices.set(key, { key: outcome, at: this.clock().getTime() }),
      (error) =>
        this.notices.set(key, {
          key: outcome,
          at: this.clock().getTime(),
          failure: error instanceof PrinterFailure ? error : new PrinterFailure('rejected'),
        }),
    );
    return { screen: messageScreen(ctx.language, text(ctx.language, 'sending')) };
  }
}
