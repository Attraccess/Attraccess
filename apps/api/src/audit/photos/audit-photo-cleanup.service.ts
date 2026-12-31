import { Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { AuditPhotoFileStorage } from './audit-photo-file-storage';
import { AUDIT_PHOTO_STORE, type AuditPhotoStore } from './audit-photo-store.port';

const HOUR_MS = 60 * 60 * 1000;
const BATCH = 500;

/**
 * Deletes the photos whose audit entry was deleted, and files no photo belongs to. Several API nodes may do it at once.
 * A new file belongs to a photo only a moment later, so only older ones count.
 */
@Injectable()
export class AuditPhotoCleanupService {
  private readonly logger = new Logger(AuditPhotoCleanupService.name);

  constructor(
    @Inject(AUDIT_PHOTO_STORE) private readonly store: AuditPhotoStore,
    private readonly files: AuditPhotoFileStorage,
  ) {}

  @Interval(HOUR_MS)
  async runScheduled(): Promise<void> {
    try {
      await this.run();
    } catch (error) {
      this.logger.error(`Audit photo cleanup failed: ${(error as Error).message}`);
    }
  }

  async run(now = new Date()): Promise<void> {
    for (;;) {
      const { deleted, filenames } = await this.store.deleteWithoutEntry(BATCH);
      for (const filename of filenames) await this.files.remove(filename);
      if (deleted) this.logger.log(`Deleted ${deleted} audit photos with their entries`);
      if (deleted < BATCH) break;
    }
    const files = await this.files.filesBefore(new Date(now.getTime() - HOUR_MS));
    for (let start = 0; start < files.length; start += BATCH) {
      const batch = files.slice(start, start + BATCH);
      const known = await this.store.knownFilenames(batch);
      for (const filename of batch) if (!known.has(filename)) await this.files.remove(filename);
    }
  }
}
