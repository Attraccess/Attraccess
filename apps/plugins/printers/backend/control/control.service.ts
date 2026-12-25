// Pause, resume, cancel, light and start, checked, sent once and audited. Web and reader call the same methods.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { PrinterAudit, type PrinterActor } from '../audit';
import { PENDING_START_MS, PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import type { PrinterCommand, PrinterSnapshot } from '../drivers/contract';
import { isOtherModel } from '../files/model-match';
import { PrinterFiles, type StoredPlate } from '../files/file.service';
import { isActive, toMg } from '../prints/material';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { FileRow, PendingStart, PrinterRow, PrintRow } from '../storage';
import { PrinterAccess, type PrinterRights } from './access.service';
import { PrinterFailure } from './failure';
import { matchMaterials, mixesSpools } from './materials';

export type ControlAction = 'pause' | 'resume' | 'cancel' | 'light';

export interface StartRequest {
  fileId: number;
  plate?: number;
  /** Per filament of the file the printer slot. Left out: chosen automatically when the match is clear. */
  materialMapping?: number[];
  bedConfirmed: boolean;
}

@Injectable()
export class PrinterControl {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAccess) private readonly access: PrinterAccess,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  openPrint(printerId: number): Promise<PrintRow | null> {
    return this.store.tables.prints.findOne({ where: { openKey: String(printerId) } });
  }

  async rightsOf(actor: PrinterActor, printer: PrinterRow): Promise<PrinterRights> {
    const rights = await this.access.rights(actor, printer, await this.openPrint(printer.id));
    // At a reader a manager without a session may only stop things, not start them.
    if (!actor.viaReader || !rights.manager || rights.hasSession) return rights;
    return { ...rights, start: false, control: false };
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
    if (action === 'cancel' && !isActive(snapshot.state)) throw new PrinterFailure('not_printing');
    const command: PrinterCommand =
      action === 'light' ? { type: 'light', on: on ?? !snapshot.light } : { type: action };
    await this.send(printer.id, command);
    const names = { pause: 'paused', resume: 'resumed', cancel: 'cancelled', light: 'light' } as const;
    await this.audit.record(names[action], actor, printer.id, {
      printerName: printer.name,
      resourceId: printer.resourceId ?? undefined,
      ...(command.type === 'light' ? { on: command.on } : {}),
    });
  }

  private async send(printerId: number, command: PrinterCommand): Promise<void> {
    const connection = this.connections.connection(printerId);
    if (!connection) throw new PrinterFailure('offline');
    const { outcome, reason } = await connection.execute(command);
    if (outcome === 'confirmed' || outcome === 'sent') return;
    if (reason === 'developer_mode_required') throw new PrinterFailure('developer_mode_required');
    if (outcome === 'unreachable') throw new PrinterFailure('offline');
    throw new PrinterFailure(outcome === 'unconfirmed' ? 'unconfirmed' : 'rejected');
  }

  /** Holds the printer for one start at a time, across API instances. */
  private async reserve(printer: PrinterRow, pending: PendingStart): Promise<void> {
    const where = { id: printer.id, pendingStart: null };
    if (await this.store.tables.printers.update(where, { pendingStart: pending })) return;
    const current = (await this.store.get(printer.id))?.pendingStart as PendingStart | null;
    if (current && this.clock().getTime() - Date.parse(current.at) < PENDING_START_MS) throw new PrinterFailure('busy');
    await this.store.tables.printers.update({ id: printer.id }, { pendingStart: null });
    if (!(await this.store.tables.printers.update(where, { pendingStart: pending }))) throw new PrinterFailure('busy');
  }

  private release(printerId: number): Promise<number> {
    return this.store.tables.printers.update({ id: printerId }, { pendingStart: null });
  }

  /** Everything that can be refused before the file travels. */
  private prepare(printer: PrinterRow, snapshot: PrinterSnapshot, file: FileRow, request: StartRequest) {
    if (!snapshot.controllable) throw new PrinterFailure('status_only');
    if (!snapshot.capabilities.has('start') || !snapshot.capabilities.has('upload'))
      throw new PrinterFailure('not_supported');
    if (isActive(snapshot.state) || snapshot.state === 'error') throw new PrinterFailure('busy');
    if (request.bedConfirmed !== true) throw new PrinterFailure('bed_not_confirmed');
    if (isOtherModel(file.printerModel, printer.model)) throw new PrinterFailure('wrong_model');
    const plates = file.plates as StoredPlate[];
    const plate = request.plate === undefined ? plates[0] : plates.find((item) => item.plate === request.plate);
    if (!plate) throw new PrinterFailure('plate_missing');
    let mapping = request.materialMapping;
    if (snapshot.capabilities.has('materials') && snapshot.materials.length > 0) {
      mapping ??= matchMaterials(plate.filaments, snapshot.materials) ?? undefined;
      if (!mapping) throw new PrinterFailure('mapping_needed');
      if (mixesSpools(mapping)) throw new PrinterFailure('mixed_spools');
    }
    return { plate, mapping };
  }

  async start(actor: PrinterActor, printer: PrinterRow, request: StartRequest): Promise<void> {
    let rights = await this.rightsOf(actor, printer);
    if (!rights.start) throw new PrinterFailure(rights.hasSession || rights.manager ? 'not_allowed' : 'no_session');
    const snapshot = this.requireOnline(printer.id);
    const file = await this.files.get(printer.id, request.fileId, rights.manager ? null : actor.id);
    const { plate, mapping } = this.prepare(printer, snapshot, file, request);
    const sessions = printer.resourceId ? await this.context.resourceAccess.getActiveSessions(printer.resourceId) : [];
    const usageId = sessions.find((session) => session.userId === actor.id)?.usageId ?? null;
    await this.reserve(printer, {
      userId: actor.id,
      usageId,
      fileName: file.name,
      fileMg: toMg(plate.grams),
      at: this.clock().toISOString(),
    });
    try {
      const connection = this.connections.connection(printer.id);
      if (!connection) throw new PrinterFailure('offline');
      const path = await connection.uploadFile(this.files.pathOf(file), file.name).catch(() => {
        throw new PrinterFailure('upload_failed');
      });
      // The upload may take minutes: the session may be over and the printer busy by now.
      rights = await this.rightsOf(actor, printer);
      if (!rights.start) throw new PrinterFailure('no_session');
      if (isActive(this.requireOnline(printer.id).state)) throw new PrinterFailure('busy');
      await this.send(printer.id, {
        type: 'start',
        path,
        plate: plate.plate,
        ...(mapping ? { materialMapping: mapping } : {}),
      });
    } catch (error) {
      // An unconfirmed start may run after all: then the reservation still names who started it.
      if (!(error instanceof PrinterFailure && error.code === 'unconfirmed')) await this.release(printer.id);
      throw error;
    }
    await this.audit.record('started', actor, printer.id, {
      printerName: printer.name,
      resourceId: printer.resourceId ?? undefined,
      fileName: file.name,
    });
  }
}
