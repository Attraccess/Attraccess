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
  type ReaderUiRefreshContext,
  type ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import { workOf } from '../../shared/machine/canHandle';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterControl, type ControlAction } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { PrinterFiles } from '../files/file.service';
import { platesOf } from '../files/plates-of';
import { isActive } from '../drivers/contract';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrinterRow } from '../storage';
import { HeatQueue } from './heat-queue';
import { LateWork } from './late-work';
import { publishReaderServices } from './runtime';
import { cancelScreen, fileScreen, filesScreen, messageScreen, type FileState } from './screens';
import { answered, slotQuestion, slotQuestionScreen } from './slot-choice';
import { duration, failureLine, nowText, stateText, text, type Lang } from './texts';
import { openPage, PrinterTile } from './tile/tile.service';

/** A reader is told about new progress at most this often. */
const INVALIDATE_MS = 10_000;

const fileState = ({ fileId = 0, page = 0, bed = false, mapping }: Partial<FileState>): FileState => ({
  fileId,
  page,
  bed,
  mapping,
});

@Injectable()
export class PrinterReader implements OnModuleInit, OnModuleDestroy {
  private stop: (() => void) | null = null;
  private readonly lastInvalidated = new Map<number, number>();
  private readonly trailing = new Map<number, NodeJS.Timeout>();
  invalidateMs = INVALIDATE_MS;
  readonly late: LateWork;
  private readonly heats = new HeatQueue();
  private readonly tile: PrinterTile;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {
    this.late = new LateWork(clock);
    this.tile = new PrinterTile(control, connections, this.late, this.heats, clock);
  }

  onModuleInit(): void {
    publishReaderServices({
      slots: (ctx) => this.slots(ctx),
      action: (ctx) => this.action(ctx),
      refresh: (ctx) => this.refresh(ctx),
    });
    this.stop = this.connections.subscribe(({ printerId, previous, snapshot }) => {
      const changed =
        previous.state !== snapshot.state ||
        previous.online !== snapshot.online ||
        workOf(previous) !== workOf(snapshot);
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
          caption: nowText(lang, snapshot),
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
      if (openPage(ctx)) return { screen: await this.tile.screen(ctx, printer, { failure: error }) };
      return { screen: messageScreen(lang, failureLine(error, lang)) };
    }
  }

  /** A drawn page as it looks now; the other screens stay as they are. */
  async refresh(ctx: ReaderUiRefreshContext): Promise<ReaderUiScreen | null> {
    const printer = openPage(ctx) && (await this.store.byResource(ctx.resourceId));
    return printer ? this.tile.screen(ctx, printer) : null;
  }

  private async handle(ctx: ReaderUiActionContext, printer: PrinterRow): Promise<ReaderUiActionResult> {
    const lang = ctx.language;
    const actor = { id: ctx.userId, viaReader: true };
    const state = (ctx.screen?.state ?? {}) as Partial<FileState>;
    const back = ctx.actionId === READER_UI_BACK_ACTION;
    const key = ctx.screen?.key ?? null;
    const answer = await this.tile.tap(ctx, printer);
    if (answer) return answer;
    const action = back ? (key === 'file' || key === 'pick' ? 'files' : 'main') : ctx.actionId;
    switch (action) {
      case 'ask-cancel':
        return { screen: cancelScreen(lang) };
      case 'pause':
      case 'resume':
      case 'cancel':
      case 'light':
        return this.sent(ctx, printer, this.control.command(actor, printer, action as ControlAction));
      case 'files':
        return { screen: filesScreen(lang, await this.ownFiles(actor, printer), back ? (state.page ?? 0) : 0) };
      case 'page':
        return { screen: filesScreen(lang, await this.ownFiles(actor, printer), ctx.value ?? 0) };
      case 'file':
        return this.file(ctx, printer, { fileId: ctx.value ?? 0, bed: false, page: state.page ?? 0 });
      case 'bed':
      case 'pick-page':
        return this.file(ctx, printer, { ...fileState(state), bed: action === 'bed' });
      case 'pick':
        return this.file(ctx, printer, fileState(state), ctx.value ?? 0);
      case 'start':
        return this.start(ctx, printer, state);
      default:
        return this.main(ctx, printer);
    }
  }

  private start(
    ctx: ReaderUiActionContext,
    printer: PrinterRow,
    { bed, fileId, mapping }: Partial<FileState>,
  ): Promise<ReaderUiActionResult> {
    if (!bed || !fileId) return this.main(ctx, printer);
    const work = this.control.start({ id: ctx.userId, viaReader: true }, printer, {
      fileId,
      bedConfirmed: true,
      ...(mapping ? { materialMapping: mapping } : {}),
    });
    return this.sent(ctx, printer, work);
  }

  /** Only the person's own files are offered here, also to managers. */
  private async ownFiles(actor: { id: number }, printer: PrinterRow) {
    const rights = await this.control.rightsOf({ ...actor, viaReader: true }, printer);
    if (!rights.start) throw new PrinterFailure(rights.hasSession ? 'not_allowed' : 'no_session');
    const offered = await this.files.list(printer, actor.id);
    return offered.flatMap(({ file, outdated }) => (outdated ? [] : [file]));
  }

  /** The way to starting a file: a slot per colour where that is not clear, then the empty bed. */
  private async file(
    ctx: ReaderUiActionContext,
    printer: PrinterRow,
    state: FileState,
    picked?: number,
  ): Promise<ReaderUiActionResult> {
    await this.ownFiles({ id: ctx.userId }, printer);
    const { file, outdated } = await this.files.toStart(printer, state.fileId, ctx.userId);
    if (outdated) throw new PrinterFailure('file_outdated');
    if (platesOf(file).length > 1) return { screen: fileScreen(ctx.language, file, true, { ...state, bed: false }) };
    const snapshot = this.connections.snapshot(printer.id);
    let { mapping } = state;
    let question = slotQuestion(file, snapshot, mapping);
    if (question && picked !== undefined) {
      if (!question.slots.some((slot) => slot.slot === picked)) throw new PrinterFailure('slot_missing');
      mapping = answered(question, mapping, picked);
      question = slotQuestion(file, snapshot, mapping);
    }
    const next = { ...state, mapping };
    if (!question) return { screen: fileScreen(ctx.language, file, false, next) };
    const page = ctx.actionId === 'pick-page' ? (ctx.value ?? 0) : 0;
    return { screen: slotQuestionScreen(ctx.language, question, { ...next, bed: false }, page) };
  }

  private async main(ctx: ReaderUiActionContext, printer: PrinterRow): Promise<ReaderUiActionResult> {
    return { screen: await this.tile.screen(ctx, printer) };
  }

  private sent(ctx: ReaderUiActionContext, printer: PrinterRow, work: Promise<void>): Promise<ReaderUiActionResult> {
    return this.late.within(ctx, printer.id, work, () => this.main(ctx, printer));
  }
}
