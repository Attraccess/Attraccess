// Who may slice for which printer, and what the slicer page needs to know about it.
import { Inject, Injectable } from '@nestjs/common';
import {
  profileKey,
  type BuildVolume,
  type NozzleProfiles,
  type NozzleView,
  type SliceChoices,
  type SlicerContext,
  type SlicingSetup,
} from '../../shared/slicer/types';
import type { PrinterActor } from '../audit';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { PrinterConnections } from '../printers/connections.service';
import type { PrinterRow } from '../storage';
import { PRESENCE_MS, SlicerClient } from './client';
import { filamentGone } from './offered';
import { SlicerProfiles, type MachineCache } from './profiles.service';
import { FileReadiness, nozzleOf } from './readiness.service';
import { SlicerSettings } from './settings.service';
import { namesNoMaterials, slotsOf } from './slice.service';

/** How long an answer about the sidecar being there is used again. */
const AVAILABLE_MS = 15_000;

export interface SlicingGrant {
  manager: boolean;
  advanced: boolean;
  setup: SlicingSetup;
  machine: MachineCache;
  /** The printable space with the usual nozzle: objects are placed before one is chosen. */
  volume: BuildVolume;
}

const nozzlesOf = (setup: SlicingSetup, machine: MachineCache): NozzleView[] =>
  setup.nozzles.map((nozzle) => {
    const key = profileKey(nozzle.machine);
    const { name, diameter, volume, limits } = machine[key];
    return { key, name, diameter, volume, limits };
  });

/** The offered nozzle of the diameter the printer reports; of several alike, the usual one. */
function mounted(nozzles: readonly NozzleView[], usual: string, diameter: number | null): string | null {
  const alike = nozzles.filter((nozzle) => nozzle.diameter === diameter);
  return (alike.find(({ key }) => key === usual) ?? alike[0])?.key ?? null;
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
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
  ) {}

  /** What the person may slice on this printer. Throws when they may not. */
  async require(actor: PrinterActor, printer: PrinterRow): Promise<SlicingGrant> {
    if (!(await this.settings.configured())) throw new PrinterFailure('slicer_off');
    const rights = await this.control.rightsOf(actor, printer);
    const row = await this.profiles.of(printer.id);
    if (!rights.upload || (!rights.manager && row?.membersMaySlice === false))
      throw new PrinterFailure('slicing_disabled');
    // With nothing left to slice with, the pages still show the file and say what is missing.
    const setup = (await this.readiness.setupOf(printer)).setup ?? (row?.setup as SlicingSetup | null | undefined);
    const machine = row?.machine as MachineCache | null | undefined;
    if (!row || !setup || !machine) throw new PrinterFailure('no_profile');
    return {
      manager: rights.manager,
      advanced: rights.manager || row.membersAdvanced,
      setup,
      machine,
      volume: machine[setup.nozzle].volume,
    };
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
    const { setup: usable } = await this.readiness.setupOf(printer);
    const { maxModelMb } = await this.settings.limits();
    const nozzles = nozzlesOf(setup, machine);
    const mountedDiameter = snapshot.nozzleDiameter ?? null;
    return {
      printerId: printer.id,
      printerName: printer.name,
      resourceId: printer.resourceId ?? null,
      nozzles,
      nozzle: setup.nozzle,
      mountedNozzle: mounted(nozzles, setup.nozzle, mountedDiameter),
      mountedDiameter,
      plates: setup.plates,
      plate: setup.plate,
      slots,
      spool,
      noMaterials: namesNoMaterials(printer, snapshot),
      advanced,
      available: await this.available(),
      maxModelMb,
      ...(usable ? {} : { profileMissing: true }),
    };
  }

  /** What people may slice with on one nozzle of the printer. */
  async profilesOn({ setup, machine, advanced }: SlicingGrant, nozzle: string): Promise<NozzleProfiles> {
    const { key, cache, qualities, processes, filaments } = await this.profiles.offer(setup, machine, nozzle);
    const usual = new Set(Object.values(qualities));
    return {
      nozzle: key,
      qualities,
      processes: processes
        .filter((process) => advanced || usual.has(process.key))
        .map(({ key: processKey, name, layerHeight, defaults }) => ({ key: processKey, name, layerHeight, defaults })),
      filaments: filaments.map(({ ref: _ref, ...filament }) => filament),
      usualFilaments: cache.usualFilaments,
    };
  }

  /** The limits a change is held to, and a check that it names only what the printer offers. */
  async checker({ setup, machine }: SlicingGrant, wanted: Pick<SliceChoices, 'nozzle'> | undefined) {
    const key = nozzleOf(setup, wanted?.nozzle ?? null);
    const offer = wanted && (await this.profiles.offer(setup, machine, key));
    /** What is stored already stays: it may have been offered before, and then the slice says so. */
    const check = (next: SliceChoices, stored: SliceChoices): void => {
      const isNew = <T>(value: T | null | undefined, before: T | null | undefined, offered: readonly T[]) =>
        value !== null && value !== undefined && value !== before && !offered.includes(value);
      const nozzles = setup.nozzles.map((nozzle) => profileKey(nozzle.machine));
      if (isNew(next.nozzle, stored.nozzle, nozzles)) throw new PrinterFailure('nozzle_gone');
      if (isNew(next.plate, stored.plate, setup.plates)) throw new PrinterFailure('plate_gone');
      const processes = offer?.processes.map((process) => process.key) ?? [];
      if (isNew(next.process, stored.process, processes)) throw new PrinterFailure('process_gone');
      const filaments = offer?.filaments.map((filament) => filament.key) ?? [];
      for (const [place, name] of Object.entries(next.filaments))
        if (isNew(name, stored.filaments[place], filaments)) throw filamentGone(name);
    };
    return { limits: machine[key].limits, check };
  }
}
