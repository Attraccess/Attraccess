// What the slicer page shows of everything: which printers a person may use, their files with the state on each
// printer, and already sliced files with the printers they are for.
import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser, PluginContext } from '@attraccess/plugins-backend-sdk';
import type {
  FilePrinterState,
  LibraryEntry,
  MeshInfo,
  SlicedFileView,
  SlicerOverview,
  SlicerPrinter,
} from '../../shared/slicer/types';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterAccess } from '../control/access.service';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { driverById } from '../drivers/registry';
import { PrinterFiles } from '../files/file.service';
import { isOtherModel } from '../files/model-match';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import { MANAGE_PRINTERS } from '../permissions';
import type { FileRow, PrinterRow, SliceJobRow, SliceProjectRow } from '../storage';
import { SlicerAccess } from './access.service';
import { SliceQueue } from './queue.service';
import { FileReadiness, Lookup, type PrinterSetup } from './readiness.service';
import { SlicerSettings } from './settings.service';

/** A printer the person may keep files for. */
export interface UsablePrinter {
  printer: PrinterRow;
  setup: PrinterSetup;
  /** The person may slice models for it. */
  slices: boolean;
}

const extensionsOf = (printer: PrinterRow): readonly string[] => driverById(printer.driver)?.fileExtensions ?? [];

@Injectable()
export class SlicerLibrary {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAccess) private readonly printerAccess: PrinterAccess,
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
    @Inject(SlicerAccess) private readonly access: SlicerAccess,
    @Inject(SliceQueue) private readonly queue: SliceQueue,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
  ) {}

  /** Whether the person may see everybody's files here. */
  isManager(user: AuthenticatedUser): Promise<boolean> {
    return this.context.resourceAccess.hasPermission(user, MANAGE_PRINTERS);
  }

  private async mayKeepFilesFor(user: AuthenticatedUser, printer: PrinterRow) {
    const visible =
      (await this.printerAccess.isManager(user, printer.resourceId)) ||
      (printer.resourceId !== null && (await this.context.resourceAccess.canSee(user, printer.resourceId)));
    if (!visible) return null;
    const rights = await this.control.rightsOf(user, printer);
    return rights.upload ? rights : null;
  }

  async usable(user: AuthenticatedUser, lookup = new Lookup()): Promise<UsablePrinter[]> {
    const configured = await this.settings.configured();
    const usable: UsablePrinter[] = [];
    for (const printer of await this.store.list()) {
      const rights = await this.mayKeepFilesFor(user, printer);
      if (!rights) continue;
      const setup = await this.readiness.setupOf(printer, lookup);
      const slices = configured && !!setup.setup && (rights.manager || setup.membersMaySlice);
      usable.push({ printer, setup, slices });
    }
    return usable;
  }

  view({ printer, setup, slices }: UsablePrinter): SlicerPrinter {
    return {
      id: printer.id,
      name: printer.name,
      resourceId: printer.resourceId ?? null,
      online: this.connections.snapshot(printer.id).online,
      extensions: [...extensionsOf(printer)],
      slices,
      volume: (setup.setup && setup.machine?.[setup.setup.nozzle]?.volume) ?? null,
    };
  }

  private async hasFiles(userId: number): Promise<boolean> {
    if ((await this.store.tables.sliceProjects.count({ userId })) > 0) return true;
    return (await this.store.tables.files.count({ userId, projectId: null })) > 0;
  }

  async overview(user: AuthenticatedUser): Promise<SlicerOverview> {
    const configured = await this.settings.configured();
    const manager = await this.isManager(user);
    const usable = await this.usable(user);
    let offered = configured && (usable.some((item) => item.slices) || (await this.hasFiles(user.id)));
    // Who sets printers up is shown the page while none is, so they find out what is missing.
    if (configured && !offered && manager)
      offered = !(await this.store.tables.printerSlicing.find()).some((row) => row.setup !== null);
    return {
      userId: user.id,
      offered,
      manager,
      printers: usable.map((item) => this.view(item)),
      configured,
      available: offered && (await this.access.available()),
    };
  }

  /**
   * Where a file stands on each of `printers`. `jobs` and `results` are those of the file, the jobs oldest first.
   */
  async states(
    project: SliceProjectRow,
    printers: readonly UsablePrinter[],
    jobs: readonly SliceJobRow[],
    results: readonly FileRow[],
    lookup = new Lookup(),
  ): Promise<FilePrinterState[]> {
    const states: FilePrinterState[] = [];
    for (const { printer } of printers) {
      const job = jobs.filter((item) => item.printerId === printer.id && item.state !== 'cancelled').at(-1);
      const at = (state: FilePrinterState['state'], reason?: FilePrinterState['reason']) =>
        states.push({ printerId: printer.id, name: printer.name, state, ...(reason ? { reason } : {}) });
      if (job?.state === 'waiting' || job?.state === 'running') {
        at(job.state);
        continue;
      }
      const own = results.find((file) => file.printerId === printer.id);
      const reason = own ? await this.readiness.outdated(own, printer, lookup) : null;
      // A failed slice takes nothing away: once the change is undone, the result before it is what would be made now.
      if (job?.state === 'failed' && (!own || reason)) {
        at('failed');
        continue;
      }
      if (own) {
        at(reason ? 'outdated' : 'ready', reason ?? undefined);
        continue;
      }
      // The result of an identical printer counts while this one was never set up.
      let served = false;
      for (const other of results) if (!served) served = await this.readiness.servesAs(other, printer, lookup);
      at(served ? 'ready' : 'none');
    }
    return states;
  }

  private async names(user: AuthenticatedUser, printers: readonly UsablePrinter[], ids: number[]) {
    // Only who may know who uses each of the resources is told whose files these are.
    for (const { printer } of printers)
      if (
        printer.resourceId !== null &&
        !(await this.context.resourceAccess.canSeeUsageAttribution(user, printer.resourceId))
      )
        return new Map<number, string>();
    return this.context.hostData.users.getDisplayNames([...new Set(ids)]);
  }

  /** Whose file it is, when that is another person the caller may know about. */
  async ownerOf(user: AuthenticatedUser, project: SliceProjectRow): Promise<string | null> {
    if (project.userId === user.id) return null;
    return (await this.names(user, await this.usable(user), [project.userId])).get(project.userId) ?? null;
  }

  /** The files of the person, the last used first; `everybody` needs a manager. */
  async entries(user: AuthenticatedUser, everybody: boolean): Promise<LibraryEntry[]> {
    const all = everybody && (await this.isManager(user));
    const lookup = new Lookup();
    const usable = await this.usable(user, lookup);
    const projects = await this.store.tables.sliceProjects.find({
      where: all ? {} : { userId: user.id },
      orderBy: [{ field: 'lastUsedAt', direction: 'desc' }],
      limit: 1000,
    });
    const uploads = await this.store.tables.files.find({
      where: { projectId: null, ...(all ? {} : { userId: user.id }) },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1000,
    });
    const names = all
      ? await this.names(
          user,
          usable,
          [...projects, ...uploads].map((item) => item.userId),
        )
      : new Map<number, string>();
    const ids = projects.map((project) => project.id);
    const jobs = await this.queue.of(ids);
    const results = ids.length ? await this.store.tables.files.find({ where: { projectId: { in: ids } } }) : [];
    await this.readiness.preload(lookup, projects);
    const entries: LibraryEntry[] = [];
    for (const project of projects) {
      const own = results.filter((file) => file.projectId === project.id);
      const states = await this.states(
        project,
        usable.filter((item) => item.slices || own.some((file) => file.printerId === item.printer.id)),
        jobs.filter((job) => job.projectId === project.id),
        own,
        lookup,
      );
      const colors = (project.meshes as MeshInfo[]).flatMap((mesh) => [mesh.color, ...mesh.paintColors]);
      entries.push({
        kind: 'model',
        id: project.id,
        name: project.name,
        userId: project.userId,
        owner: names.get(project.userId) ?? null,
        lastUsedAt: project.lastUsedAt.toISOString(),
        colors: new Set(colors.filter(Boolean)).size,
        printers: states.filter((state) => state.state !== 'none'),
      });
    }
    const uploadIds = uploads.map((file) => file.id);
    const links = uploadIds.length
      ? await this.store.tables.filePrinters.find({ where: { fileId: { in: uploadIds } } })
      : [];
    for (const file of uploads) {
      const printerIds = links.filter((link) => link.fileId === file.id).map((link) => link.printerId);
      entries.push({
        kind: 'sliced',
        id: file.id,
        name: file.name,
        userId: file.userId,
        owner: names.get(file.userId) ?? null,
        lastUsedAt: file.createdAt.toISOString(),
        colors: 0,
        unassigned: printerIds.length === 0,
        printers: usable
          .filter((item) => printerIds.includes(item.printer.id))
          .map((item) => ({ printerId: item.printer.id, name: item.printer.name, state: 'ready' as const })),
      });
    }
    return entries.sort((a, b) => (a.lastUsedAt < b.lastUsedAt ? 1 : -1));
  }

  /** The printer to open a file with: the last used for it, else the last the person used, else the only one. */
  async preselect(user: AuthenticatedUser, project: SliceProjectRow, usable: readonly UsablePrinter[]) {
    const may = new Set(usable.filter((item) => item.slices).map((item) => item.printer.id));
    if (project.lastPrinterId !== null && may.has(project.lastPrinterId)) return project.lastPrinterId;
    const recent = await this.store.tables.sliceProjects.find({
      where: { userId: user.id, lastPrinterId: { isNull: false } },
      orderBy: [{ field: 'lastUsedAt', direction: 'desc' }],
      limit: 20,
    });
    const last = recent.map((item) => item.lastPrinterId as number).find((id) => may.has(id));
    return last ?? (may.size === 1 ? [...may][0] : null);
  }

  /* ----- already sliced files ----- */

  private candidates(file: FileRow, usable: readonly UsablePrinter[]): SlicedFileView['candidates'] {
    const name = file.name.toLowerCase();
    return usable.map(({ printer, setup }) => {
      const takes = extensionsOf(printer).some((extension) => name.endsWith(extension));
      const other = isOtherModel(file.printerModel, printer.model);
      // Where the printer names no model, the profile it slices with may name it. Only to preselect, never to refuse.
      const known = printer.model ?? (setup.setup && setup.machine?.[setup.setup.nozzle]?.system) ?? null;
      return {
        printerId: printer.id,
        name: printer.name,
        refusal: !takes ? ('type' as const) : other ? ('model' as const) : null,
        named: takes && !!file.printerModel && !!known && !isOtherModel(file.printerModel, known),
      };
    });
  }

  private async slicedView(file: FileRow, usable: readonly UsablePrinter[]): Promise<SlicedFileView> {
    const printerIds = await this.files.printersOf(file.id);
    const seen = printerIds.filter((id) => usable.some((item) => item.printer.id === id));
    return {
      id: file.id,
      name: file.name,
      printerModel: file.printerModel,
      printerIds: seen,
      isElsewhere: seen.length < printerIds.length,
      candidates: this.candidates(file, usable),
    };
  }

  /** The uploaded file, when it is the person's or they manage the printers. */
  private async upload(user: AuthenticatedUser, fileId: number): Promise<FileRow> {
    const file = await this.store.tables.files.get(fileId);
    if (!file || file.projectId !== null || (file.userId !== user.id && !(await this.isManager(user))))
      throw new PrinterFailure('file_missing');
    return file;
  }

  async sliced(user: AuthenticatedUser, fileId: number): Promise<SlicedFileView> {
    return this.slicedView(await this.upload(user, fileId), await this.usable(user));
  }

  /**
   * Takes in an already sliced file. When only one printer can have it, it is offered there at once; else the person
   * names the printers.
   */
  async addSliced(user: AuthenticatedUser, name: string, body: Parameters<PrinterFiles['save']>[3]) {
    const usable = await this.usable(user);
    const lower = name.toLowerCase();
    const extensions = [...new Set(usable.flatMap((item) => extensionsOf(item.printer)))].sort(
      (a, b) => b.length - a.length,
    );
    const home = usable.find((item) => extensionsOf(item.printer).some((extension) => lower.endsWith(extension)));
    if (!home) throw new PrinterFailure('file_type_unknown');
    const file = await this.files.save(home.printer, user.id, name, body, [], extensions);
    const fitting = this.candidates(file, usable).filter((candidate) => !candidate.refusal);
    if (fitting.length === 0) {
      await this.files.remove(file);
      throw new PrinterFailure('wrong_model');
    }
    if (fitting.length === 1) await this.files.setPrinters(file, [fitting[0].printerId]);
    return { view: await this.slicedView(file, usable), added: fitting.length === 1 ? [fitting[0].printerId] : [] };
  }

  /** Changes the printers of an uploaded file; printers the person may not use stay as they are. */
  async setPrinters(user: AuthenticatedUser, fileId: number, printerIds: number[]) {
    const file = await this.upload(user, fileId);
    const usable = await this.usable(user);
    const candidates = this.candidates(file, usable);
    const current = await this.files.printersOf(file.id);
    const added = printerIds.filter((id) => !current.includes(id));
    if (added.some((id) => candidates.find((item) => item.printerId === id)?.refusal !== null))
      throw new PrinterFailure('not_allowed');
    const kept = current.filter((id) => !usable.some((item) => item.printer.id === id));
    const next = [...new Set([...kept, ...printerIds])];
    if (next.length === 0) throw new PrinterFailure('no_printer');
    await this.files.setPrinters(file, next);
    return { file, added, view: await this.slicedView(file, usable), usable };
  }

  async removeSliced(user: AuthenticatedUser, fileId: number) {
    const file = await this.upload(user, fileId);
    const printerIds = await this.files.printersOf(file.id);
    await this.files.remove(file);
    return { file, printerIds };
  }
}
