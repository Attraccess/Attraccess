// Pause, resume, cancel, light, start, and filament, movement and temperatures: checked, sent once and audited. Web and reader call the same methods.
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { isChanging } from '../../shared/machine/canHandle';
import { PrinterAudit, type AuditDetails, type PrinterActor, type PrinterAuditAction } from '../audit';
import { PENDING_START_MS, PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { isActive, type PrinterCommand, type PrinterConnection, type PrinterSnapshot } from '../drivers/contract';
import { isOtherModel } from '../files/model-match';
import { PrinterFiles } from '../files/file.service';
import { platesOf } from '../files/plates-of';
import { PrinterNotifier } from '../notifications/notifier';
import { MANAGE_PRINTERS } from '../permissions';
import { weightMg } from '../prints/material';
import { pageOf } from '../prints/message';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import { mixesSpools } from '../../shared/slicer/colors';
import type { Whose } from '../slicer/readiness.service';
import type { FileRow, PendingStart, PrinterRow, PrintRow } from '../storage';
import { PrinterAccess, type PrinterRights } from './access.service';
import { PrinterFailure } from './failure';
import { checkedMapping, suggestedMapping } from './materials';
import { auditOf, checkOperation, type Operation } from './operations';
import { explained, refusalFailure, uploadFailure } from './refusal';
import { startState } from './starting';

export type ControlAction = 'pause' | 'resume' | 'cancel' | 'light';

export interface StartRequest {
  fileId: number;
  plate?: number;
  /** Per filament of the file the printer slot. Left out: chosen automatically when the match is clear. */
  materialMapping?: number[];
  bedConfirmed: boolean;
}

/** Proxies in front of Attraccess give up after 30 s or more. */
const ANSWER_WITHIN_MS = 25_000;

/** A start that was checked and holds the printer. */
interface Start {
  actor: PrinterActor;
  printer: PrinterRow;
  file: FileRow;
  plate: number;
  mapping?: number[];
  pending: PendingStart;
  token: string;
}

@Injectable()
export class PrinterControl {
  /** Printers a command for filament or movement is on its way to: a second press is not a second command. */
  private readonly operating = new Map<number, Promise<unknown>>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAccess) private readonly access: PrinterAccess,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
    @Inject(PrinterNotifier) private readonly notifier: PrinterNotifier,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  openPrint(printerId: number): Promise<PrintRow | null> {
    return this.store.tables.prints.findOne({ where: { openKey: String(printerId) } });
  }

  async rightsOf(actor: PrinterActor, printer: PrinterRow): Promise<PrinterRights> {
    const rights = await this.access.rights(actor, printer, await this.openPrint(printer.id));
    // At a reader a manager without a session may only stop things: no resuming, light, filament, movement or heat.
    if (!actor.viaReader || !rights.manager || rights.hasSession) return rights;
    return { ...rights, control: false };
  }

  /** Whose files the person sees on this printer. */
  async whose(actor: PrinterActor, rights: PrinterRights): Promise<Whose> {
    if (!rights.manager) return actor.id;
    return (await this.context.resourceAccess.hasPermission(actor, MANAGE_PRINTERS)) ? null : { maintainer: actor.id };
  }

  private requireOnline(printerId: number): PrinterSnapshot {
    const snapshot = this.connections.snapshot(printerId);
    if (!snapshot.online) throw new PrinterFailure('offline');
    return snapshot;
  }

  async command(actor: PrinterActor, printer: PrinterRow, action: ControlAction, on?: boolean): Promise<void> {
    const rights = await this.rightsOf(actor, printer);
    // Managers at a reader may pause without a session, but not switch the light or resume.
    const allowed = action === 'cancel' ? rights.cancel : action === 'pause' ? rights.cancel : rights.control;
    if (!allowed) throw new PrinterFailure(rights.hasSession || rights.manager ? 'not_allowed' : 'no_session');
    const snapshot = this.requireOnline(printer.id);
    if (!snapshot.controllable) throw new PrinterFailure('status_only');
    const capability = action === 'light' ? 'light' : action === 'cancel' ? 'cancel' : 'pause';
    if (!snapshot.capabilities.has(capability)) throw new PrinterFailure('not_supported');
    if (action === 'pause' && snapshot.state !== 'printing') throw new PrinterFailure('not_printing');
    if (action === 'resume' && snapshot.state !== 'paused') throw new PrinterFailure('not_printing');
    // Half loaded, the filament would be missing in the print.
    if (action === 'resume' && snapshot.filament.operation) throw new PrinterFailure('filament_running');
    if (action === 'cancel' && !isActive(snapshot.state)) throw new PrinterFailure('not_printing');
    const command: PrinterCommand =
      action === 'light' ? { type: 'light', on: on ?? !snapshot.light } : { type: action };
    const names = { pause: 'paused', resume: 'resumed', cancel: 'cancelled', light: 'light' } as const;
    const detail = command.type === 'light' ? { on: command.on } : {};
    await this.sendAudited(actor, printer, command, { action: names[action], detail });
  }

  /** Writes an entry too when the printer did not answer: it may have done it all the same. */
  private async sendAudited(
    actor: PrinterActor,
    printer: PrinterRow,
    command: PrinterCommand,
    { action, detail }: { action: PrinterAuditAction; detail: AuditDetails },
  ): Promise<'done' | 'sent'> {
    const record = (more: AuditDetails = {}) =>
      this.audit.record(action, actor, printer.id, {
        printerName: printer.name,
        resourceId: printer.resourceId ?? undefined,
        ...detail,
        ...more,
      });
    try {
      const result = await this.send(printer.id, command);
      await record();
      return result;
    } catch (error) {
      if (error instanceof PrinterFailure && error.code === 'unconfirmed') await record({ unconfirmed: true });
      throw error;
    }
  }

  /** Filament, movement and temperatures. `sent`: it takes longer, and the printer's reports tell how it goes. */
  async operate(actor: PrinterActor, known: PrinterRow, operation: Operation): Promise<'done' | 'sent'> {
    // A start may have been reserved since the page was drawn or while the tap waited.
    const printer = (await this.store.get(known.id)) ?? known;
    const rights = await this.rightsOf(actor, printer);
    if (!rights.control)
      throw new PrinterFailure(
        rights.hasSession || (rights.manager && !actor.viaReader) ? 'not_allowed' : 'no_session',
      );
    // Switching a heater off must not get lost: it waits for its turn.
    if (operation.type === 'temperature' && operation.celsius === 0)
      while (this.operating.has(printer.id)) await this.operating.get(printer.id);
    const snapshot = this.requireOnline(printer.id);
    if (!snapshot.controllable) throw new PrinterFailure('status_only');
    checkOperation(snapshot, operation);
    if (startState(printer, this.clock()) || this.operating.has(printer.id)) throw new PrinterFailure('busy');
    const work = this.sendAudited(actor, printer, operation, auditOf(operation)).finally(() =>
      this.operating.delete(printer.id),
    );
    this.operating.set(
      printer.id,
      work.catch(() => undefined),
    );
    return work;
  }

  private async send(printerId: number, command: PrinterCommand): Promise<'done' | 'sent'> {
    const connection = this.connections.connection(printerId);
    if (!connection) throw new PrinterFailure('offline');
    const result = await connection.execute(command);
    const failure = refusalFailure(result);
    if (failure) throw failure;
    return result.outcome === 'sent' ? 'sent' : 'done';
  }

  /** Holds the printer for one start at a time, across API instances. */
  private async reserve(printer: PrinterRow, pending: PendingStart): Promise<string> {
    const startToken = randomUUID();
    const claim = (from: string | null) =>
      this.store.tables.printers.update({ id: printer.id, startToken: from }, { startToken, pendingStart: pending });
    if (!(await claim(null))) {
      const current = await this.store.get(printer.id);
      const state = current && startState(current, this.clock());
      if (state === 'unconfirmed') throw new PrinterFailure('start_open');
      if (!current || state || !(await claim(current.startToken))) throw new PrinterFailure('busy');
    }
    this.store.changed(printer.id);
    return startToken;
  }

  /** Says that the start is still wanted; false when it is no longer ours. */
  private async renew(printerId: number, startToken: string, pending: PendingStart): Promise<boolean> {
    const pendingStart = { ...pending, at: this.clock().toISOString() };
    return (await this.store.tables.printers.update({ id: printerId, startToken }, { pendingStart })) > 0;
  }

  private async release(printerId: number, startToken: string): Promise<void> {
    await this.store.tables.printers.update({ id: printerId, startToken }, { startToken: null, pendingStart: null });
    this.store.changed(printerId);
  }

  /** A print starts only on a printer that does nothing else and waits for nobody. */
  private checkFree(printerId: number, snapshot: PrinterSnapshot): void {
    // The printer may not show yet what it was just told.
    if (isActive(snapshot.state) || snapshot.state === 'error' || this.operating.has(printerId))
      throw new PrinterFailure('busy');
    if (snapshot.filament.operation) throw new PrinterFailure('filament_running');
    if (isChanging(snapshot)) throw new PrinterFailure('filament_waiting');
  }

  /** Everything that can be refused before the file travels. */
  private prepare(printer: PrinterRow, snapshot: PrinterSnapshot, file: FileRow, request: StartRequest) {
    if (!snapshot.controllable) throw new PrinterFailure('status_only');
    if (!snapshot.capabilities.has('start') || !snapshot.capabilities.has('upload'))
      throw new PrinterFailure('not_supported');
    this.checkFree(printer.id, snapshot);
    if (request.bedConfirmed !== true) throw new PrinterFailure('bed_not_confirmed');
    if (isOtherModel(file.printerModel, printer.model)) throw new PrinterFailure('wrong_model');
    const plates = platesOf(file);
    const plate = request.plate === undefined ? plates[0] : plates.find((item) => item.plate === request.plate);
    if (!plate) throw new PrinterFailure('plate_missing');
    if (!snapshot.capabilities.has('materials') || snapshot.materials.length === 0) return { plate };
    const chosen = request.materialMapping ?? suggestedMapping(file.slotMapping, plate.filaments, snapshot.materials);
    const mapping = chosen && checkedMapping(plate.filaments, snapshot.materials, chosen);
    if (!mapping) throw new PrinterFailure('mapping_needed');
    if (mixesSpools(mapping)) throw new PrinterFailure('mixed_spools');
    return { plate, mapping };
  }

  /** Checks the wish and holds the printer for it; the file has not travelled yet. */
  private async begin(actor: PrinterActor, printer: PrinterRow, request: StartRequest): Promise<Start> {
    const rights = await this.rightsOf(actor, printer);
    if (!rights.start) throw new PrinterFailure(rights.hasSession ? 'not_allowed' : 'no_session');
    const snapshot = this.requireOnline(printer.id);
    const { file, outdated } = await this.files.toStart(
      printer,
      request.fileId,
      // At a reader only one's own files are started, also by managers.
      actor.viaReader ? actor.id : await this.whose(actor, rights),
    );
    // A result the file or the printer's setup moved away from would print something else than what is shown.
    if (outdated) throw new PrinterFailure('file_outdated');
    const { plate, mapping } = this.prepare(printer, snapshot, file, request);
    const pending: PendingStart = {
      userId: actor.id,
      usageId: await this.sessionOf(actor, printer),
      fileName: file.name,
      fileMg: weightMg(plate.grams),
      at: this.clock().toISOString(),
    };
    return { actor, printer, file, plate: plate.plate, mapping, pending, token: await this.reserve(printer, pending) };
  }

  private async sessionOf(actor: PrinterActor, printer: PrinterRow): Promise<number | null> {
    const sessions = printer.resourceId ? await this.context.resourceAccess.getActiveSessions(printer.resourceId) : [];
    return sessions.find((session) => session.userId === actor.id)?.usageId ?? null;
  }

  /** An upload may take minutes: the session, the settings and the printer may be others by now. */
  private async stillAllowed(actor: PrinterActor, printerId: number, used: PrinterConnection): Promise<PrinterRow> {
    const printer = await this.store.get(printerId);
    if (!printer || this.connections.connection(printerId) !== used) throw new PrinterFailure('offline');
    const rights = await this.rightsOf(actor, printer);
    if (!rights.start) throw new PrinterFailure(rights.hasSession ? 'not_allowed' : 'no_session');
    this.checkFree(printerId, this.requireOnline(printerId));
    return printer;
  }

  private async carryOut({ actor, printer, file, plate, mapping, pending, token }: Start): Promise<void> {
    const renewing = setInterval(() => {
      this.renew(printer.id, token, pending).catch(() => undefined);
    }, PENDING_START_MS / 4);
    renewing.unref();
    let current: PrinterRow;
    let held = pending;
    try {
      const connection = this.connections.connection(printer.id);
      if (!connection) throw new PrinterFailure('offline');
      const copy = await this.files.copyToSend(file);
      const path = await connection
        .uploadFile(copy.path, file.name)
        .catch((error) => {
          throw uploadFailure(error);
        })
        .finally(copy.remove);
      clearInterval(renewing);
      current = await this.stillAllowed(actor, printer.id, connection);
      if (!(await this.files.stillFits(current, file)))
        throw new PrinterFailure(file.projectId === null ? 'file_missing' : 'file_outdated');
      const usageId = await this.sessionOf(actor, current);
      held = { ...pending, usageId, path };
      if (!(await this.renew(printer.id, token, held))) throw new PrinterFailure('busy');
      await this.send(printer.id, {
        type: 'start',
        path,
        name: file.name,
        plate,
        ...(mapping ? { materialMapping: mapping } : {}),
      });
    } catch (error) {
      // An unconfirmed start may run after all: then the reservation still names who started it.
      if (error instanceof PrinterFailure && error.code === 'unconfirmed') {
        await this.renew(printer.id, token, { ...held, unconfirmed: true });
        this.store.changed(printer.id);
      } else await this.release(printer.id, token);
      throw error;
    } finally {
      clearInterval(renewing);
    }
    // Printing is using the file: it is not removed as unused.
    if (file.projectId !== null)
      await this.store.tables.sliceProjects.update({ id: file.projectId }, { lastUsedAt: this.clock() });
    await this.audit.record('started', actor, printer.id, {
      printerName: current.name,
      resourceId: current.resourceId ?? undefined,
      fileName: file.name,
    });
  }

  /** Sends the file and starts it. Large files take minutes. */
  async start(actor: PrinterActor, printer: PrinterRow, request: StartRequest): Promise<void> {
    await this.carryOut(await this.begin(actor, printer, request));
  }

  /**
   * As `start`, for somebody who waits for an answer: `sending` when the file is not at the printer after `budgetMs`.
   * The start goes on, and the person gets a message when it fails.
   */
  async startOrHandOver(
    actor: PrinterActor,
    printer: PrinterRow,
    request: StartRequest,
    budgetMs = ANSWER_WITHIN_MS,
  ): Promise<'started' | 'sending'> {
    const start = await this.begin(actor, printer, request);
    const work = this.carryOut(start).then(() => 'started' as const);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'sending'>((resolve) => {
      timer = setTimeout(() => resolve('sending'), budgetMs);
    });
    const answer = await Promise.race([work, late]).finally(() => clearTimeout(timer));
    if (answer === 'sending') void work.catch((error) => this.tellFailedStart(start, error));
    return answer;
  }

  private async tellFailedStart({ actor, printer, file, token }: Start, error: unknown): Promise<void> {
    if (!(error instanceof PrinterFailure))
      this.context.logger.warn?.(`A print was not started: ${error instanceof Error ? error.message : error}`);
    const message = { key: `start-${token}`, printerName: printer.name, fileName: file.name, url: pageOf(printer) };
    const failure = error instanceof PrinterFailure ? error : new PrinterFailure('rejected');
    if (failure.code === 'unconfirmed') await this.notifier.unconfirmed(actor.id, message, explained(failure));
    else await this.notifier.notStarted(actor.id, message, explained(failure));
  }
}
