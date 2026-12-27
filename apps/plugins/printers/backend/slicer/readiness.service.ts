// Which printers a result of the slicer can be started on. The one place with these rules: the lists, the start of a
// print on the web and at a reader, and the slicer pages all ask here.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { NO_LIMITS, type PrinterLimits } from '../../shared/slicer/options';
import type { OutdatedReason, SlicingSetup } from '../../shared/slicer/types';
import { driverById } from '../drivers/registry';
import { PrinterStore } from '../printers/store';
import type { FileRow, PrinterRow, SlicePlateRow, SliceProjectRow } from '../storage';
import { hashOf } from './fingerprint';
import { inputOf } from './plates';
import type { MachineCache } from './profiles.service';

export interface PrinterSetup {
  /** Stands for the printer's profiles and the kind of file it takes; null: it cannot slice. `setup` with no hash:
   * one of its profiles is gone. */
  hash: string | null;
  limits: PrinterLimits;
  setup: SlicingSetup | null;
  machine: MachineCache | null;
  membersMaySlice: boolean;
  membersAdvanced: boolean;
}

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

/** The imported profiles a setup is made of. They never change, but a manager can remove one. */
export const importedIds = (setup: SlicingSetup): number[] =>
  [setup.machine, ...setup.materials.map((item) => item.profile), ...Object.values(setup.processes)].flatMap((ref) =>
    ref.source === 'imported' ? [ref.id] : [],
  );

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

  private async readSetup(printer: PrinterRow, { options }: Lookup): Promise<PrinterSetup> {
    const row = await this.tables.printerSlicing.get(printer.id, options);
    const setup = (row?.setup ?? null) as SlicingSetup | null;
    const machine = (row?.machine ?? null) as MachineCache | null;
    const members = {
      membersMaySlice: row?.membersMaySlice !== false,
      membersAdvanced: row?.membersAdvanced !== false,
    };
    if (!setup || !machine || !driverById(printer.driver))
      return { ...members, hash: null, limits: NO_LIMITS, setup: null, machine: null };
    const used = importedIds(setup);
    const rows = used.length ? await this.tables.slicerProfiles.find({ where: { id: { in: used } } }, options) : [];
    const existing = new Set(rows.map((item) => item.id));
    const removed = used.filter((id) => !existing.has(id));
    // Without one of its profiles the printer cannot slice, and no result is what it would make now.
    const hash = removed.length ? null : hashOf({ setup, machine, removed, output: outputOf(printer) });
    return { ...members, hash, limits: machine.limits ?? NO_LIMITS, setup, machine };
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
    const { hash, limits } = await this.setupOf(printer, lookup);
    if (file.setup !== hash) return 'printer';
    const plate = (await this.plates(project.id, lookup)).find((item) => item.printerId === printer.id);
    return file.input === inputOf(project, plate, limits) ? null : 'model';
  }

  /**
   * Whether a result of another printer counts for this one: the file was never set up here, both printers slice with
   * the same setup and the result still is what its own printer would make now.
   */
  async servesAs(file: FileRow, printer: PrinterRow, lookup = new Lookup()): Promise<boolean> {
    if (file.projectId === null || file.printerId === printer.id) return false;
    if ((await this.plates(file.projectId, lookup)).some((item) => item.printerId === printer.id)) return false;
    if ((await this.setupOf(printer, lookup)).hash !== file.setup) return false;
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
    const { hash } = await this.setupOf(printer, lookup);
    if (hash) {
      const alike = await this.tables.files.find({
        where: { setup: hash, ...(whose === null ? {} : { userId: ownerIn(whose) }) },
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
