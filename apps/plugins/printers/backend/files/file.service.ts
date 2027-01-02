// The sliced files kept in Attraccess, so they can be prepared while a printer is switched off: uploaded ones, named
// for one or more printers, and the results of the slicer, each for one printer.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterFailure } from '../control/failure';
import { driverById } from '../drivers/registry';
import { MANAGE_PRINTERS } from '../permissions';
import { PrinterStore } from '../printers/store';
import { atomically } from '../slicer/atomically';
import { FileReadiness, Lookup, markOf, type Made, type Offered, type Whose } from '../slicer/readiness.service';
import type { FileRow, PrinterRow } from '../storage';
import { platesOf, type StoredPlate } from './plates-of';
import { requireRoom } from './quota';
import { safeFileName } from './safe-name';
import { readSlicedFile } from './sliced-file';
import { filesFolder } from './storage-folder';

/** A result of the slicer to be kept. */
export interface Result {
  userId: number;
  projectId: number;
  printerId: number;
  name: string;
  /** Where the sliced file is. */
  path: string;
  extension: string;
  /** The picture the browser drew of the plate. */
  preview?: Buffer;
  /** The chosen printer slots. */
  slotMapping: number[] | null;
  input: string;
  setup: string;
  made: Made;
}

/** The printers there are, for asking about many files where else they are offered. */
export interface Others {
  printers: readonly PrinterRow[];
  lookup: Lookup;
}

/** What an upload leaves behind when the process ends in the middle is deleted after this time. */
const ORPHAN_AGE_MS = 24 * 3_600_000;
/** `<stored name>`, `<stored name>.part` and `<stored name>.<plate>.preview`; nothing else in the folder is ours. */
const STORED_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.part|\.\d+\.preview)?$/;
const BATCH = 100;

/**
 * The owners who no longer exist. No answer or an empty one is a fault of the lookup rather than nobody left: then
 * nobody counts as gone. Those who manage printers are asked for along with the owners, so that the answer is not
 * empty when every owner is gone.
 */
export async function deletedUsers(context: PluginContext, owners: ReadonlySet<number>): Promise<number[]> {
  if (owners.size === 0) return [];
  const { users } = context.hostData;
  const existing = await users
    .listIdsWithAnyPermission([MANAGE_PRINTERS])
    .then((managers) => users.getDisplayNames([...new Set([...owners, ...managers])]))
    .catch(() => null);
  return existing?.size ? [...owners].filter((userId) => !existing.has(userId)) : [];
}

@Injectable()
export class PrinterFiles {
  folder = filesFolder();
  private readonly uploading = new Set<number>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
  ) {}

  pathOf(file: Pick<FileRow, 'storedName'>): string {
    return join(this.folder, file.storedName);
  }

  private previewPath(storedName: string, plate: number): string {
    return join(this.folder, `${storedName}.${plate}.preview`);
  }

  /**
   * Stores the upload of `userId`, one at a time per person, for the printers it is named for. The stream is written
   * to disk as it arrives and removed on any failure. `home` decides which file types are taken.
   */
  async save(
    home: PrinterRow,
    userId: number,
    originalName: string,
    body: Readable,
    printerIds: readonly number[] = [home.id],
    extensions: readonly string[] = driverById(home.driver)?.fileExtensions ?? [],
  ): Promise<FileRow> {
    const name = safeFileName(originalName, extensions);
    if (!name) throw new PrinterFailure('file_type');
    if (this.uploading.has(userId)) throw new PrinterFailure('upload_running');
    this.uploading.add(userId);
    try {
      await requireRoom(this.store, userId, { bytes: 1, items: 1 });
      const { maxUploadMb } = await this.store.settings();
      await mkdir(this.folder, { recursive: true });
      const temporary = join(this.folder, `${randomUUID()}.part`);
      try {
        const sizeBytes = await this.write(body, temporary, maxUploadMb);
        if (sizeBytes === 0) throw new PrinterFailure('file_empty');
        return await this.keep(temporary, sizeBytes, name, {
          printerIds,
          row: { printerId: home.id, userId, projectId: null, input: null, setup: null, made: null, slotMapping: null },
          room: (scope) => requireRoom(this.store, userId, { bytes: sizeBytes, items: 1 }, { scope }),
        });
      } finally {
        await rm(temporary, { force: true });
      }
    } finally {
      this.uploading.delete(userId);
    }
  }

  /**
   * Keeps a result of the slicer in place of the one the file had for this printer. `first` runs in the same
   * transaction, before anything changes, and throws when the result is not wanted any more.
   */
  async saveResult(
    { path, name: wanted, extension, preview, ...row }: Result,
    first: (scope: PluginTransactionScope) => Promise<void>,
    then: (scope: PluginTransactionScope, file: FileRow) => Promise<void>,
  ): Promise<FileRow> {
    const name = safeFileName(`${wanted}${extension}`, [extension]) ?? `model${extension}`;
    await mkdir(this.folder, { recursive: true });
    const temporary = join(this.folder, `${randomUUID()}.part`);
    try {
      await copyFile(path, temporary);
      const { size } = await stat(temporary);
      let replaced: FileRow[] = [];
      const file = await this.keep(temporary, size, name, {
        printerIds: [row.printerId],
        row,
        preview,
        room: async (scope) => {
          await first(scope);
          replaced = await this.store.tables.files.find(
            { where: { projectId: row.projectId, printerId: row.printerId } },
            { scope },
          );
          const freed = replaced.reduce((sum, file) => sum + file.sizeBytes, 0);
          await requireRoom(
            this.store,
            row.userId,
            { bytes: size, items: 0, freed },
            { scope, code: 'result_no_room' },
          );
          for (const old of replaced) await this.store.tables.files.delete({ id: old.id }, { scope });
        },
        then,
      });
      await Promise.all(replaced.map((old) => this.removeData(old)));
      return file;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async keep(
    temporary: string,
    sizeBytes: number,
    name: string,
    {
      printerIds,
      row,
      preview,
      room,
      then,
    }: {
      printerIds: readonly number[];
      row: Pick<FileRow, 'printerId' | 'userId' | 'projectId' | 'input' | 'setup' | 'made' | 'slotMapping'>;
      preview?: Buffer;
      /** Refuses what there is no room for, in the transaction that stores it. */
      room: (scope: PluginTransactionScope) => Promise<void>;
      then?: (scope: PluginTransactionScope, file: FileRow) => Promise<void>;
    },
  ): Promise<FileRow> {
    const info = await readSlicedFile(temporary, name).catch(() => {
      throw new PrinterFailure('file_unreadable');
    });
    if (info.plates.length === 0) throw new PrinterFailure('file_not_sliced');
    const storedName = randomUUID();
    const written: string[] = [];
    try {
      const plates: StoredPlate[] = [];
      for (const { preview: own, ...plate } of info.plates) {
        const picture = own ?? (plates.length === 0 ? preview : undefined);
        if (picture) {
          const path = this.previewPath(storedName, plate.plate);
          written.push(path);
          await writeFile(path, picture);
        }
        plates.push({ ...plate, hasPreview: !!picture });
      }
      const target = join(this.folder, storedName);
      await rename(temporary, target);
      written.push(target);
      return await atomically(this.context.persistence, async (scope) => {
        await room(scope);
        const file = await this.store.tables.files.insert(
          { ...row, name, storedName, sizeBytes, printerModel: info.printerModel, plates },
          { scope },
        );
        for (const printerId of printerIds)
          await this.store.tables.filePrinters.insert({ fileId: file.id, printerId }, { scope });
        await then?.(scope, file);
        return file;
      });
    } catch (error) {
      await Promise.all(written.map((path) => rm(path, { force: true })));
      throw error;
    }
  }

  private async write(body: Readable, path: string, maxMb: number): Promise<number> {
    const maxBytes = maxMb * 1024 * 1024;
    let size = 0;
    await pipeline(
      body,
      async function* limit(source: AsyncIterable<Buffer>) {
        for await (const chunk of source) {
          size += chunk.length;
          if (size > maxBytes) throw new PrinterFailure('file_too_large', { max: maxMb });
          yield chunk;
        }
      },
      createWriteStream(path),
    );
    return size;
  }

  /** The files offered on a printer. */
  list(printer: PrinterRow, whose: Whose): Promise<Offered[]> {
    return this.readiness.filesOn(printer, whose);
  }

  /** The file, when this printer offers it and it is one of `whose`. */
  async get(printer: PrinterRow, fileId: number, whose: Whose): Promise<Offered> {
    const offered = await this.readiness.fileOn(printer, fileId, whose);
    if (!offered) throw new PrinterFailure('file_missing');
    return offered;
  }

  /**
   * `get` for a start: a result of an identical printer that no longer counts for this one is outdated, not gone.
   */
  async toStart(printer: PrinterRow, fileId: number, whose: Whose): Promise<Offered> {
    const offered = await this.readiness.fileOn(printer, fileId, whose);
    if (offered) return offered;
    const file = await this.store.tables.files.get(fileId);
    const lapsed =
      !!file &&
      file.projectId !== null &&
      file.printerId !== printer.id &&
      (whose === null || file.userId === (typeof whose === 'number' ? whose : whose.maintainer)) &&
      (await this.readiness.makes(markOf(file), printer));
    throw new PrinterFailure(lapsed ? 'file_outdated' : 'file_missing');
  }

  /**
   * Whether a file that has travelled to the printer may be started there. It was confirmed as it was sent, so changing,
   * replacing or deleting it meanwhile stops nothing. A printer that was set up anew or that the file was taken from is
   * another matter: there it may be the wrong one.
   */
  async stillFits(printer: PrinterRow, file: FileRow): Promise<boolean> {
    if (file.projectId !== null) return this.readiness.makes(markOf(file), printer);
    // The links first: a file that is deleted in between was still offered here, or is found to be gone.
    if ((await this.printersOf(file.id)).includes(printer.id)) return true;
    return (await this.store.tables.files.get(file.id)) === null;
  }

  async printersOf(fileId: number, scope?: PluginTransactionScope): Promise<number[]> {
    const links = await this.store.tables.filePrinters.find(
      { where: { fileId }, orderBy: [{ field: 'printerId' }] },
      { scope },
    );
    return links.map((link) => link.printerId);
  }

  async others(): Promise<Others> {
    return { printers: await this.store.list(), lookup: new Lookup() };
  }

  /**
   * Whether another printer offers the file too: an upload named for it, or a result that counts on an identical one.
   */
  async isElsewhere(file: FileRow, printerId: number, { printers, lookup }: Others): Promise<boolean> {
    if ((await this.printersOf(file.id)).some((id) => id !== printerId)) return true;
    for (const printer of printers)
      if (printer.id !== printerId && (await this.readiness.servesAs(file, printer, lookup))) return true;
    return false;
  }

  /** The printers a file is offered on, `printer` first: deleting it there takes it from all of them. */
  async offeredOn(file: FileRow, printer: PrinterRow): Promise<PrinterRow[]> {
    const others = (await this.printersOf(file.id)).filter((id) => id !== printer.id);
    const rows = await Promise.all(others.map((id) => this.store.get(id)));
    return [printer, ...rows.filter((row) => !!row)];
  }

  /** Offers an uploaded file on these printers instead of the ones it was on. */
  async setPrinters(file: FileRow, printerIds: readonly number[]): Promise<void> {
    await atomically(this.context.persistence, async (scope) => {
      // Deleted meanwhile.
      if (!(await this.store.tables.files.get(file.id, { scope }))) throw new PrinterFailure('file_missing');
      await this.store.tables.filePrinters.delete({ fileId: file.id }, { scope });
      for (const printerId of printerIds)
        await this.store.tables.filePrinters.insert({ fileId: file.id, printerId }, { scope });
      if (printerIds.length && !printerIds.includes(file.printerId))
        await this.store.tables.files.update({ id: file.id }, { printerId: printerIds[0] }, { scope });
    });
  }

  /** A copy to send to a printer: the file may be replaced or deleted while it travels. */
  async copyToSend(file: FileRow): Promise<{ path: string; remove: () => Promise<void> }> {
    const path = join(this.folder, `${randomUUID()}.part`);
    await copyFile(this.pathOf(file), path).catch(() => {
      throw new PrinterFailure('file_missing');
    });
    return { path, remove: () => rm(path, { force: true }) };
  }

  preview(file: FileRow, plate: number): Promise<Buffer | null> {
    return readFile(this.previewPath(file.storedName, plate)).catch(() => null);
  }

  async remove(file: FileRow): Promise<void> {
    await atomically(this.context.persistence, (scope) => this.removeIn(scope, file));
  }

  /** The rows, and the data on disk once they are gone for good. */
  private async removeIn(scope: PluginTransactionScope, file: FileRow): Promise<void> {
    await this.store.tables.filePrinters.delete({ fileId: file.id }, { scope });
    await this.store.tables.files.delete({ id: file.id }, { scope });
    scope.afterCommit(() => this.removeData(file));
  }

  /** Takes a file from one printer; it stays on the others it is on, and goes with the last one. */
  async removeFrom({ id }: FileRow, printerId: number): Promise<void> {
    await atomically(this.context.persistence, async (scope) => {
      const file = await this.store.tables.files.get(id, { scope });
      if (!file) return;
      await this.store.tables.filePrinters.delete({ fileId: id, printerId }, { scope });
      const [other] = await this.printersOf(id, scope);
      if (other === undefined) await this.removeIn(scope, file);
      else if (file.printerId === printerId)
        await this.store.tables.files.update({ id }, { printerId: other }, { scope });
    });
  }

  /** All results of a file of the slicer, on every printer. */
  async removeResults(projectId: number, scope: PluginTransactionScope): Promise<void> {
    const results = await this.store.tables.files.find({ where: { projectId } }, { scope });
    for (const file of results) await this.removeIn(scope, file);
  }

  /**
   * With a printer that is deleted goes what is only on it. A file that is also on another printer stays there, and so
   * does an uploaded one nobody has named a printer for yet.
   */
  async removeAll(printerId: number, scope: PluginTransactionScope): Promise<void> {
    const spare = await this.store.tables.printers.findOne({ where: { id: { ne: printerId } } }, { scope });
    for (const file of await this.store.tables.files.find({ where: { printerId } }, { scope })) {
      const named = await this.printersOf(file.id, scope);
      const isUnnamed = named.length === 0 && file.projectId === null;
      const other = named.find((id) => id !== printerId) ?? (isUnnamed ? spare?.id : undefined);
      if (other === undefined) await this.removeIn(scope, file);
      else await this.store.tables.files.update({ id: file.id }, { printerId: other }, { scope });
    }
    await this.store.tables.filePrinters.delete({ printerId }, { scope });
  }

  /**
   * Deletes what no person can reach any more: files on disk without a row that are older than `olderThanMs`, and the
   * files of people who no longer exist.
   */
  async removeOrphans(olderThanMs = ORPHAN_AGE_MS): Promise<void> {
    await this.removeStrayData(Date.now() - olderThanMs);
    await this.removeFilesOfDeletedUsers();
  }

  private async removeStrayData(before: number): Promise<void> {
    const old = new Map<string, string[]>();
    for (const entry of await readdir(this.folder).catch(() => [])) {
      const storedName = STORED_FILE.exec(entry)?.[1];
      if (!storedName) continue;
      const path = join(this.folder, entry);
      const changed = await stat(path).catch(() => null);
      if (changed && changed.mtimeMs <= before) old.set(storedName, [...(old.get(storedName) ?? []), path]);
    }
    const names = [...old.keys()];
    for (let at = 0; at < names.length; at += BATCH) {
      const batch = names.slice(at, at + BATCH);
      const rows = await this.store.tables.files.find({ where: { storedName: { in: batch } } });
      const known = new Set(rows.map((row) => row.storedName));
      const stray = batch.flatMap((name) =>
        (old.get(name) ?? []).filter((path) => !known.has(name) || path.endsWith('.part')),
      );
      await this.deletePaths(stray);
    }
  }

  private async removeFilesOfDeletedUsers(): Promise<void> {
    const owners = new Set<number>();
    let batch: FileRow[] = [];
    do {
      batch = await this.store.tables.files.find({
        where: { id: { gt: batch.at(-1)?.id ?? 0 } },
        orderBy: [{ field: 'id' }],
        limit: BATCH,
      });
      for (const file of batch) owners.add(file.userId);
    } while (batch.length === BATCH);
    for (const userId of await deletedUsers(this.context, owners))
      for (const file of await this.store.tables.files.find({ where: { userId } })) await this.remove(file);
  }

  private async removeData(file: FileRow): Promise<void> {
    const plates = platesOf(file);
    const paths = [this.pathOf(file), ...plates.map((plate) => this.previewPath(file.storedName, plate.plate))];
    await this.deletePaths(paths);
  }

  private async deletePaths(paths: string[]): Promise<void> {
    await Promise.all(paths.map((path) => rm(path, { force: true }))).catch((error) =>
      this.context.logger.warn?.(`A printer file could not be removed: ${error}`),
    );
  }
}
