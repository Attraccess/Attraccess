// Uploaded sliced files: stored once in Attraccess, so they can be prepared while the printer is switched off.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PLUGIN_CONTEXT } from '../constants';
import type { PrinterDriver } from '../drivers/contract';
import { driverById } from '../drivers/registry';
import { PrinterStore } from '../printers/store';
import type { FileRow, PrinterRow } from '../storage';
import { PrinterFailure } from '../control/failure';
import { safeFileName } from './safe-name';
import { readSlicedFile, type SlicedPlate } from './sliced-file';
import { filesFolder } from './storage-folder';

export type StoredPlate = Omit<SlicedPlate, 'preview'> & { hasPreview: boolean };

type SlicedExtras = { preview?: Buffer; slotMapping?: number[] | null };

/** Most files one person keeps per printer. */
const MAX_FILES_PER_USER = 50;
/** All files of one person per printer together, as a multiple of the upload limit. */
const MAX_TOTAL_UPLOADS = 10;
/** What an upload leaves behind when the process ends in the middle is deleted after this time. */
const ORPHAN_AGE_MS = 24 * 3_600_000;
/** `<stored name>`, `<stored name>.part` and `<stored name>.<plate>.preview`; nothing else in the folder is ours. */
const STORED_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.part|\.\d+\.preview)?$/;
const BATCH = 100;

/**
 * The owners who no longer exist. No answer or an empty one is a fault of the lookup rather than nobody left: then
 * nobody counts as gone.
 */
export async function deletedUsers(context: PluginContext, owners: ReadonlySet<number>): Promise<number[]> {
  if (owners.size === 0) return [];
  const existing = await context.hostData.users.getDisplayNames([...owners]).catch(() => null);
  return existing?.size ? [...owners].filter((userId) => !existing.has(userId)) : [];
}

/** The plates of a stored file. */
export const platesOf = (file: Pick<FileRow, 'plates'>): StoredPlate[] =>
  Array.isArray(file.plates) ? (file.plates as StoredPlate[]) : [];

@Injectable()
export class PrinterFiles {
  folder = filesFolder();
  private readonly uploading = new Set<number>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
  ) {}

  pathOf(file: Pick<FileRow, 'storedName'>): string {
    return join(this.folder, file.storedName);
  }

  private previewPath(storedName: string, plate: number): string {
    return join(this.folder, `${storedName}.${plate}.preview`);
  }

  private driverOf(printer: PrinterRow): PrinterDriver {
    const driver = driverById(printer.driver);
    if (!driver) throw new PrinterFailure('not_supported');
    return driver;
  }

  /** Refuses when `bytes` more would be too much for one person on one printer. */
  private async requireRoom(printerId: number, userId: number, bytes: number, maxUploadMb: number): Promise<void> {
    const files = await this.store.tables.files.find({ where: { printerId, userId } });
    const total = files.reduce((sum, file) => sum + file.sizeBytes, bytes);
    if (files.length >= MAX_FILES_PER_USER || total > MAX_TOTAL_UPLOADS * maxUploadMb * 1024 * 1024)
      throw new PrinterFailure('too_many_files');
  }

  /**
   * Stores the upload of `userId`, one at a time per person. The stream is written to disk as it arrives and removed
   * on any failure.
   */
  async save(
    printer: PrinterRow,
    userId: number,
    originalName: string,
    body: Readable,
    /** Of a file sliced here: the picture the browser drew, and the chosen printer slots. */
    sliced: SlicedExtras = {},
  ): Promise<FileRow> {
    const name = safeFileName(originalName, this.driverOf(printer).fileExtensions);
    if (!name) throw new PrinterFailure('file_type');
    if (this.uploading.has(userId)) throw new PrinterFailure('upload_running');
    this.uploading.add(userId);
    try {
      return await this.receive(printer, userId, name, body, sliced);
    } finally {
      this.uploading.delete(userId);
    }
  }

  private async receive(
    printer: PrinterRow,
    userId: number,
    name: string,
    body: Readable,
    sliced: SlicedExtras,
  ): Promise<FileRow> {
    const { maxUploadMb } = await this.store.settings();
    await this.requireRoom(printer.id, userId, 1, maxUploadMb);
    await mkdir(this.folder, { recursive: true });
    const storedName = randomUUID();
    const temporary = join(this.folder, `${storedName}.part`);
    const written: string[] = [temporary];
    try {
      const sizeBytes = await this.write(body, temporary, maxUploadMb);
      if (sizeBytes === 0) throw new PrinterFailure('file_empty');
      const info = await readSlicedFile(temporary, name).catch(() => {
        throw new PrinterFailure('file_unreadable');
      });
      if (info.plates.length === 0) throw new PrinterFailure('file_not_sliced');
      const plates: StoredPlate[] = [];
      for (const { preview: own, ...plate } of info.plates) {
        const preview = own ?? (plates.length === 0 ? sliced.preview : undefined);
        if (preview) {
          const path = this.previewPath(storedName, plate.plate);
          written.push(path);
          await writeFile(path, preview);
        }
        plates.push({ ...plate, hasPreview: !!preview });
      }
      const target = join(this.folder, storedName);
      await rename(temporary, target);
      written.push(target);
      // Again: the person may have uploaded through another API instance meanwhile.
      await this.requireRoom(printer.id, userId, sizeBytes, maxUploadMb);
      return await this.store.tables.files.insert({
        printerId: printer.id,
        userId,
        name,
        storedName,
        sizeBytes,
        printerModel: info.printerModel,
        plates,
        slotMapping: sliced.slotMapping ?? null,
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

  /** The person's own files, newest first; managers pass no user and see all. */
  list(printerId: number, userId: number | null): Promise<FileRow[]> {
    return this.store.tables.files.find({
      where: userId === null ? { printerId } : { printerId, userId },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 500,
    });
  }

  /** The file, when it exists on this printer and `userId` (null: a manager) may see it. */
  async get(printerId: number, fileId: number, userId: number | null): Promise<FileRow> {
    const file = await this.store.tables.files.get(fileId);
    if (!file || file.printerId !== printerId || (userId !== null && file.userId !== userId))
      throw new PrinterFailure('file_missing');
    return file;
  }

  async preview(file: FileRow, plate: number): Promise<Buffer | null> {
    return readFile(this.previewPath(file.storedName, plate)).catch(() => null);
  }

  async remove(file: FileRow): Promise<void> {
    await this.store.tables.files.delete({ id: file.id });
    await this.removeData(file);
  }

  /** Deletes all files of a printer that is being removed (the rows go with the printer). */
  async removeAll(printerId: number): Promise<void> {
    for (const file of await this.store.tables.files.find({ where: { printerId } })) await this.removeData(file);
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
