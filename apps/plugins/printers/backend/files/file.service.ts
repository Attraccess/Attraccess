// Uploaded sliced files: stored once in Attraccess, so they can be prepared while the printer is switched off.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

/** Most files one person keeps per printer. */
const MAX_FILES_PER_USER = 50;

@Injectable()
export class PrinterFiles {
  folder = filesFolder();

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

  /** Stores the upload of `userId`. The stream is written to disk as it arrives and removed on any failure. */
  async save(printer: PrinterRow, userId: number, originalName: string, body: Readable): Promise<FileRow> {
    const name = safeFileName(originalName, this.driverOf(printer).fileExtensions);
    if (!name) throw new PrinterFailure('file_type');
    const { maxUploadMb } = await this.store.settings();
    if ((await this.store.tables.files.count({ printerId: printer.id, userId })) >= MAX_FILES_PER_USER)
      throw new PrinterFailure('too_many_files');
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
      for (const { preview, ...plate } of info.plates) {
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
      return await this.store.tables.files.insert({
        printerId: printer.id,
        userId,
        name,
        storedName,
        sizeBytes,
        printerModel: info.printerModel,
        plates,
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

  private async removeData(file: FileRow): Promise<void> {
    const plates = (file.plates ?? []) as StoredPlate[];
    const paths = [this.pathOf(file), ...plates.map((plate) => this.previewPath(file.storedName, plate.plate))];
    await Promise.all(paths.map((path) => rm(path, { force: true }))).catch((error) =>
      this.context.logger.warn?.(`A printer file could not be removed: ${error}`),
    );
  }
}
