// Which printers a result of the slicer can be started on. The one place with these rules: the lists, the start of a
// print on the web and at a reader, and the slicer pages all ask here.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { NO_LIMITS, type PlateType, type PrinterLimits } from '../../shared/slicer/options';
import { profileKey, type OutdatedReason, type Quality, type SlicingSetup } from '../../shared/slicer/types';
import { driverById } from '../drivers/registry';
import { PrinterStore } from '../printers/store';
import type { FileRow, PrinterRow, SlicePlateRow, SliceProjectRow } from '../storage';
import { hashOf } from './fingerprint';
import { inputOf, printerChoicesOf } from './plates';
import type { MachineCache } from './profiles.service';

export interface PrinterSetup {
  /**
   * Stands, by the key of each offered nozzle, for its printer profile and the kind of file the printer takes. A
   * result is made for one of them.
   */
  hashes: Record<string, string>;
  /** Without what a removed profile was needed for; null: the printer cannot slice. */
  setup: SlicingSetup | null;
  /** A profile it slices with was removed. */
  profileMissing: boolean;
  machine: MachineCache | null;
  membersMaySlice: boolean;
  membersAdvanced: boolean;
}

/** What a result was sliced with, by the keys its printer offers it under. */
export interface Made {
  nozzle: string;
  plate: PlateType;
  process: string;
  /** The quality the process stands for; null: it was chosen itself. */
  quality: Quality | null;
  filaments: string[];
}

/** What tells whether a slice still is what would be made now. `made`: null while it is not finished. */
export interface SliceMark {
  input: string | null;
  setup: string | null;
  made: Made | null;
}

export const markOf = (file: Pick<FileRow, 'input' | 'setup' | 'made'>): SliceMark => ({
  input: file.input,
  setup: file.setup,
  made: (file.made ?? null) as Made | null,
});

/** A file as one printer offers it. */
export interface Offered {
  file: FileRow;
  /** Null: it can be started. */
  outdated: OutdatedReason | null;
}

/**
 * Whose files are asked for: one person's, everybody's (null), or `maintainer`: who only looks after the resource of
 * this printer sees their own files, and of others what was put on this very printer, not what an identical one made.
 */
export type Whose = number | null | { maintainer: number };

const BATCH = 200;

const importedId = (key: string): number | null => {
  const id = /^imported:(\d+)$/.exec(key)?.[1];
  return id === undefined ? null : Number(id);
};

/** The nozzle that is sliced for, or the usual one when the chosen one is not offered. */
export const nozzleOf = (setup: SlicingSetup, chosen: string | null): string =>
  setup.nozzles.some(({ machine }) => profileKey(machine) === chosen) ? (chosen as string) : setup.nozzle;

/** The limits of the nozzle that is meant. */
export const limitsOn = ({ setup, machine }: PrinterSetup, nozzle: string | null): PrinterLimits =>
  (setup && machine?.[nozzleOf(setup, nozzle)]?.limits) || NO_LIMITS;

const ownerIn = (whose: number | { maintainer: number }): number =>
  typeof whose === 'number' ? whose : whose.maintainer;

export const outputOf = (printer: Pick<PrinterRow, 'driver'>): '3mf' | 'gcode' =>
  // Bambu printers start a sliced 3MF; everything else takes plain G-code.
  printer.driver === 'bambu' ? '3mf' : 'gcode';

/** Answers within one request: what was looked up once is not asked again. `scope`: read in this transaction. */
export class Lookup {
  readonly options: { scope?: PluginTransactionScope };
  readonly printers = new Map<number, Promise<PrinterRow | null>>();
  readonly setups = new Map<number, Promise<PrinterSetup>>();
  readonly projects = new Map<number, Promise<SliceProjectRow | null>>();
  readonly plates = new Map<number, Promise<SlicePlateRow[]>>();
  /** Which imported profiles exist. They never change, but a manager can remove one. */
  readonly imported = new Map<number, Promise<boolean>>();

  constructor(scope?: PluginTransactionScope) {
    this.options = { scope };
  }
}

@Injectable()
export class FileReadiness {
  constructor(@Inject(PrinterStore) private readonly store: PrinterStore) {}

  private get tables() {
    return this.store.tables;
  }

  setupOf(printer: PrinterRow, lookup = new Lookup()): Promise<PrinterSetup> {
    let known = lookup.setups.get(printer.id);
    if (!known) lookup.setups.set(printer.id, (known = this.readSetup(printer, lookup)));
    return known;
  }

  private async readSetup(printer: PrinterRow, lookup: Lookup): Promise<PrinterSetup> {
    const row = await this.tables.printerSlicing.get(printer.id, lookup.options);
    const setup = (row?.setup ?? null) as SlicingSetup | null;
    const machine = (row?.machine ?? null) as MachineCache | null;
    const members = {
      membersMaySlice: row?.membersMaySlice !== false,
      membersAdvanced: row?.membersAdvanced !== false,
    };
    const none = { ...members, hashes: {}, setup: null, machine: null };
    if (!setup || !machine || !driverById(printer.driver)) return { ...none, profileMissing: false };
    // Without one of its profiles a nozzle cannot be sliced for, and no result is what it would make now.
    const isThere = async (keys: readonly string[]) =>
      (await Promise.all(keys.map((key) => this.exists(key, lookup)))).every(Boolean);
    const nozzles: SlicingSetup['nozzles'] = [];
    for (const nozzle of setup.nozzles)
      if (await isThere([nozzle.machine, ...Object.values(nozzle.processes)].map(profileKey))) nozzles.push(nozzle);
    const filaments: string[] = [];
    for (const key of setup.filaments ?? []) if (await this.exists(key, lookup)) filaments.push(key);
    const profileMissing = nozzles.length < setup.nozzles.length || filaments.length < (setup.filaments?.length ?? 0);
    if (nozzles.length === 0 || (setup.filaments && filaments.length === 0)) return { ...none, profileMissing };
    const keys = nozzles.map((nozzle) => profileKey(nozzle.machine));
    return {
      ...members,
      hashes: Object.fromEntries(
        nozzles.map((nozzle, index) => [keys[index], hashOf({ machine: nozzle.machine, output: outputOf(printer) })]),
      ),
      setup: {
        ...setup,
        nozzles,
        nozzle: keys.includes(setup.nozzle) ? setup.nozzle : keys[0],
        filaments: setup.filaments && filaments,
      },
      machine,
      profileMissing,
    };
  }

  /** Whether the profile of this key is still there; those of OrcaSlicer always are. */
  private exists(key: string, { imported, options }: Lookup): Promise<boolean> {
    const id = importedId(key);
    if (id === null) return Promise.resolve(true);
    let known = imported.get(id);
    if (!known)
      imported.set(id, (known = this.tables.slicerProfiles.count({ id }, options).then((count) => count > 0)));
    return known;
  }

  /** Whether the printer offers everything a slice was made with, and would still make it that way. */
  async makes({ setup: hash, made }: SliceMark, printer: PrinterRow, lookup = new Lookup()): Promise<boolean> {
    const { hashes, setup } = await this.setupOf(printer, lookup);
    if (!setup || hash === null || !Object.values(hashes).includes(hash)) return false;
    if (!made) return true;
    const nozzle = setup.nozzles.find(({ machine }) => profileKey(machine) === made.nozzle);
    if (!nozzle || hashes[made.nozzle] !== hash || !setup.plates.includes(made.plate)) return false;
    if (made.quality && profileKey(nozzle.processes[made.quality]) !== made.process) return false;
    if (setup.filaments && !made.filaments.every((key) => setup.filaments?.includes(key))) return false;
    for (const key of [made.process, ...made.filaments]) if (!(await this.exists(key, lookup))) return false;
    return true;
  }

  /** What changed since a slice of the file was made for this printer; null: nothing that matters. */
  async changedSince(
    mark: SliceMark,
    project: SliceProjectRow,
    printer: PrinterRow,
    lookup = new Lookup(),
  ): Promise<OutdatedReason | null> {
    if (!(await this.makes(mark, printer, lookup))) return 'printer';
    const plate = (await this.plates(project.id, lookup)).find((item) => item.printerId === printer.id);
    const limits = limitsOn(await this.setupOf(printer, lookup), printerChoicesOf(plate).nozzle);
    return mark.input === inputOf(project, plate, limits) ? null : 'model';
  }

  project(id: number, lookup = new Lookup()): Promise<SliceProjectRow | null> {
    let known = lookup.projects.get(id);
    if (!known) lookup.projects.set(id, (known = this.tables.sliceProjects.get(id, lookup.options)));
    return known;
  }

  plates(projectId: number, lookup = new Lookup()): Promise<SlicePlateRow[]> {
    let known = lookup.plates.get(projectId);
    if (!known)
      lookup.plates.set(projectId, (known = this.tables.slicePlates.find({ where: { projectId } }, lookup.options)));
    return known;
  }

  private printer(id: number, lookup: Lookup): Promise<PrinterRow | null> {
    let known = lookup.printers.get(id);
    if (!known) lookup.printers.set(id, (known = this.store.get(id, lookup.options)));
    return known;
  }

  /** Reads what telling the state of many files needs in one go. */
  async preload(lookup: Lookup, projects: readonly SliceProjectRow[]): Promise<void> {
    const ids = projects.map((project) => project.id);
    const plates = ids.length
      ? await this.tables.slicePlates.find({ where: { projectId: { in: ids } } }, lookup.options)
      : [];
    const byProject = new Map(ids.map((id): [number, SlicePlateRow[]] => [id, []]));
    for (const plate of plates) byProject.get(plate.projectId)?.push(plate);
    for (const project of projects) {
      lookup.projects.set(project.id, Promise.resolve(project));
      lookup.plates.set(project.id, Promise.resolve(byProject.get(project.id) ?? []));
    }
  }

  /** Why the result no longer is what its own printer would make of the file now; null when it still is. */
  async outdated(file: FileRow, printer: PrinterRow, lookup = new Lookup()): Promise<OutdatedReason | null> {
    const project = await this.project(file.projectId as number, lookup);
    if (!project) return 'model';
    return this.changedSince(markOf(file), project, printer, lookup);
  }

  /**
   * Whether a result of another printer counts for this one: the file was never set up here, this printer
   * offers all it was made with and the result still is what its own printer would make now.
   */
  async servesAs(file: FileRow, printer: PrinterRow, lookup = new Lookup()): Promise<boolean> {
    if (file.projectId === null || file.printerId === printer.id) return false;
    if ((await this.plates(file.projectId, lookup)).some((item) => item.printerId === printer.id)) return false;
    if (!(await this.makes(markOf(file), printer, lookup))) return false;
    const own = await this.printer(file.printerId, lookup);
    return !!own && (await this.outdated(file, own, lookup)) === null;
  }

  /**
   * The result of an identical printer that a printer without one of its own offers: the newest that counts, as
   * `filesOn` picks it. What the pages show of the file there and what they offer to print is this one.
   */
  async servedFor(projectId: number, printer: PrinterRow, lookup = new Lookup()): Promise<FileRow | null> {
    const results = await this.tables.files.find(
      { where: { projectId, printerId: { ne: printer.id } }, orderBy: [{ field: 'id', direction: 'desc' }] },
      lookup.options,
    );
    for (const file of results) if (await this.servesAs(file, printer, lookup)) return file;
    return null;
  }

  /**
   * The files offered on a printer, newest first: the uploaded ones named for it, its own results, and those of an
   * identical printer.
   */
  async filesOn(printer: PrinterRow, whose: Whose): Promise<Offered[]> {
    const lookup = new Lookup();
    const owned = typeof whose === 'number' ? { userId: whose } : {};
    const found = new Map<number, FileRow>();
    for (let after = 0; ;) {
      const links = await this.tables.filePrinters.find({
        where: { printerId: printer.id, id: { gt: after } },
        orderBy: [{ field: 'id' }],
        limit: BATCH,
      });
      if (links.length === 0) break;
      after = links[links.length - 1].id;
      const ids = links.map((link) => link.fileId);
      for (const file of await this.tables.files.find({ where: { id: { in: ids }, ...owned } }))
        found.set(file.id, file);
    }
    const offered: Offered[] = [];
    for (const file of found.values())
      offered.push({ file, outdated: file.projectId === null ? null : await this.outdated(file, printer, lookup) });
    const hashes = Object.values((await this.setupOf(printer, lookup)).hashes);
    if (hashes.length > 0) {
      const alike = await this.tables.files.find({
        where: { setup: { in: hashes }, ...(whose === null ? {} : { userId: ownerIn(whose) }) },
        orderBy: [{ field: 'id', direction: 'desc' }],
        limit: 500,
      });
      // One per file: the newest.
      const taken = new Set([...found.values()].flatMap((file) => file.projectId ?? []));
      for (const file of alike) {
        if (file.projectId === null || taken.has(file.projectId)) continue;
        if (!(await this.servesAs(file, printer, lookup))) continue;
        taken.add(file.projectId);
        offered.push({ file, outdated: null });
      }
    }
    return offered.sort((a, b) => b.file.id - a.file.id);
  }

  /** The file as this printer offers it, or null. */
  async fileOn(printer: PrinterRow, fileId: number, whose: Whose): Promise<Offered | null> {
    const file = await this.tables.files.get(fileId);
    if (!file || (typeof whose === 'number' && file.userId !== whose)) return null;
    const lookup = new Lookup();
    if (await this.tables.filePrinters.findOne({ where: { fileId, printerId: printer.id } }))
      return { file, outdated: file.projectId === null ? null : await this.outdated(file, printer, lookup) };
    if (whose !== null && file.userId !== ownerIn(whose)) return null;
    return (await this.servesAs(file, printer, lookup)) ? { file, outdated: null } : null;
  }
}
