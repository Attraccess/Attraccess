// Who may slice for which printer, and what the slicer page needs to know about it.
import { Inject, Injectable } from '@nestjs/common';
import { NO_LIMITS } from '../../shared/slicer/options';
import { QUALITIES, type Quality, type SlicerContext, type SlicingSetup } from '../../shared/slicer/types';
import type { PrinterActor } from '../audit';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { PrinterConnections } from '../printers/connections.service';
import type { PrinterRow } from '../storage';
import { PRESENCE_MS, SlicerClient } from './client';
import { SlicerProfiles, type MachineCache } from './profiles.service';
import { importedIds } from './readiness.service';
import { SlicerSettings } from './settings.service';
import { namesNoMaterials, slotsOf } from './slice.service';

/** How long an answer about the sidecar being there is used again. */
const AVAILABLE_MS = 15_000;

export interface SlicingGrant {
  manager: boolean;
  advanced: boolean;
  setup: SlicingSetup;
  machine: MachineCache;
}

@Injectable()
export class SlicerAccess {
  private seen: { at: number; available: boolean } | null = null;

  constructor(
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SlicerProfiles) private readonly profiles: SlicerProfiles,
    @Inject(SlicerClient) private readonly client: SlicerClient,
  ) {}

  /** What the person may slice on this printer. Throws when they may not. */
  async require(actor: PrinterActor, printer: PrinterRow): Promise<SlicingGrant> {
    if (!(await this.settings.configured())) throw new PrinterFailure('slicer_off');
    const rights = await this.control.rightsOf(actor, printer);
    const row = await this.profiles.of(printer.id);
    if (!rights.upload || (!rights.manager && row?.membersMaySlice === false))
      throw new PrinterFailure('slicing_disabled');
    const setup = row?.setup as SlicingSetup | null | undefined;
    const machine = row?.machine as MachineCache | null | undefined;
    if (!row || !setup || !machine) throw new PrinterFailure('no_profile');
    return { manager: rights.manager, advanced: rights.manager || row.membersAdvanced, setup, machine };
  }

  /** Whether the sidecar answered lately. */
  async available(): Promise<boolean> {
    if (this.seen && Date.now() - this.seen.at < AVAILABLE_MS) return this.seen.available;
    const available = await this.client.version(PRESENCE_MS).then(
      () => true,
      () => false,
    );
    this.seen = { at: Date.now(), available };
    return available;
  }

  /** Null when slicing is not offered to this person for this printer: the pages then show nothing of it. */
  async context(actor: PrinterActor, printer: PrinterRow): Promise<SlicerContext | null> {
    const grant = await this.require(actor, printer).catch((error: unknown) => {
      if (error instanceof PrinterFailure) return null;
      throw error;
    });
    if (!grant) return null;
    const { setup, machine, advanced } = grant;
    const snapshot = this.connections.snapshot(printer.id);
    const { slots, spool } = slotsOf(printer, snapshot.materials);
    const used = importedIds(setup);
    const profileMissing = (await this.profiles.existing(used)).size < new Set(used).size;
    const { maxModelMb } = await this.settings.limits();
    return {
      printerId: printer.id,
      printerName: printer.name,
      resourceId: printer.resourceId ?? null,
      volume: machine.volume,
      nozzle: machine.nozzle,
      layerHeights: machine.layerHeights,
      limits: machine.limits ?? NO_LIMITS,
      defaults: Object.fromEntries(QUALITIES.map((quality: Quality) => [quality, machine.defaults[quality] ?? {}])),
      materials: setup.materials.map(({ name }) => ({
        name,
        type: machine.materialTypes[name] ?? null,
        profile: machine.filaments?.[name],
      })),
      slots,
      spool,
      noMaterials: namesNoMaterials(printer, snapshot),
      advanced,
      available: await this.available(),
      maxModelMb,
      ...(profileMissing ? { profileMissing } : {}),
    };
  }
}
