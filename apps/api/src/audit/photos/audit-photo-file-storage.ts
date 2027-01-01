import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { StorageConfigType } from '../../config/storage.config';

/** The private directory of audit photos, next to (never inside) the publicly served CDN tree. */
export const AUDIT_PHOTO_DIRECTORY = 'audit-photos';

const FILENAME = /^[0-9a-f-]{36}\.jpg$/;

/** Stores the photos of audit entries below `STORAGE_ROOT/audit-photos`, which no static route serves. */
@Injectable()
export class AuditPhotoFileStorage {
  private readonly logger = new Logger(AuditPhotoFileStorage.name);
  private readonly root: string;

  constructor(config: ConfigService) {
    const storage = config.get<StorageConfigType>('storage');
    if (!storage) throw new Error("Storage configuration ('storage') not found. Check ConfigModule setup.");
    this.root = path.resolve(storage.root, AUDIT_PHOTO_DIRECTORY);
  }

  private pathOf(filename: string): string {
    if (!FILENAME.test(filename)) throw new NotFoundException('Photo not found');
    return path.join(this.root, filename);
  }

  /** Returns the name of the new file. */
  async write(data: Buffer): Promise<string> {
    const filename = `${randomUUID()}.jpg`;
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    await fs.writeFile(this.pathOf(filename), data, { mode: 0o600 });
    return filename;
  }

  /** A missing file is a 404. */
  async read(filename: string): Promise<Buffer> {
    try {
      return await fs.readFile(this.pathOf(filename));
    } catch {
      throw new NotFoundException('Photo not found');
    }
  }

  async exists(filename: string): Promise<boolean> {
    return fs.access(this.pathOf(filename)).then(
      () => true,
      () => false,
    );
  }

  async remove(filename: string): Promise<void> {
    try {
      await fs.unlink(this.pathOf(filename));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.logger.warn(`Could not delete the audit photo ${filename}: ${(error as Error).message}`);
    }
  }

  /** The files last written before `before`. */
  async filesBefore(before: Date): Promise<string[]> {
    const names = (await fs.readdir(this.root).catch(() => [] as string[])).filter((name) => FILENAME.test(name));
    const old = await Promise.all(
      names.map(async (name) => {
        const stat = await fs.stat(this.pathOf(name)).catch(() => null);
        return stat && stat.mtime < before ? [name] : [];
      }),
    );
    return old.flat();
  }
}
