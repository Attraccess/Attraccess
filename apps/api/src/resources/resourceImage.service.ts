import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileStorageService } from '../common/services/file-storage.service';
import { FileUpload } from '../common/types/file-upload.types';
import { StorageConfigType } from '../config/storage.config';

import * as fs from 'fs/promises';
import * as path from 'path';

/** Next to the original: where the reader pictures were cut around (ATT-1574). It goes with the image. */
const FOCUS_SIDECAR_SUFFIX = '.focus.json';

@Injectable()
export class ResourceImageService {
  private readonly logger = new Logger(ResourceImageService.name);

  constructor(
    private readonly fileStorageService: FileStorageService,
    private readonly configService: ConfigService,
  ) {
    const storageConfig = this.configService.get<StorageConfigType>('storage');
    if (!storageConfig) {
      throw new Error('Storage configuration not found');
    }
  }

  private getResourceSubDirectory(resourceId: number): string {
    return path.join('resources', resourceId.toString(), 'original');
  }

  async saveImage(resourceId: number, file: FileUpload): Promise<string> {
    const subDirectory = this.getResourceSubDirectory(resourceId);
    return this.fileStorageService.saveFile(file, subDirectory);
  }

  async deleteImage(resourceId: number, filename: string): Promise<void> {
    const subDirectory = this.getResourceSubDirectory(resourceId);
    await this.fileStorageService.deleteFile(subDirectory, filename);
    // The image is gone already: a sidecar left behind must not fail what removed or replaced it.
    try {
      await this.fileStorageService.deleteFile(subDirectory, filename + FOCUS_SIDECAR_SUFFIX);
    } catch (error) {
      this.logger.warn(
        `Focus file of image ${filename} of resource ${resourceId} not removed: ${(error as Error).message}`,
      );
    }
  }

  /** The small file kept next to an image; null when there is none. */
  async readSidecar(resourceId: number, filename: string): Promise<string | null> {
    try {
      return await fs.readFile(await this.sidecarPath(resourceId, filename), 'utf8');
    } catch {
      return null;
    }
  }

  /**
   * Written whole or not at all, and only while the image still exists. The temporary name is unique also between
   * servers on shared storage (in containers, every server is process 1).
   */
  async writeSidecar(resourceId: number, filename: string, content: string): Promise<void> {
    const image = await this.getImagePath(resourceId, filename);
    const target = image + FOCUS_SIDECAR_SUFFIX;
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, content, { mode: 0o644 });
      await fs.rename(temporary, target);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    // Replaced or removed while the box was found: its deleteImage may have run before the rename.
    if (!(await exists(image))) {
      await fs.rm(target, { force: true });
      throw new Error(`image ${filename} of resource ${resourceId} was removed`);
    }
  }

  private async sidecarPath(resourceId: number, filename: string): Promise<string> {
    return (await this.getImagePath(resourceId, filename)) + FOCUS_SIDECAR_SUFFIX;
  }

  async getImagePath(resourceId: number, filename: string): Promise<string> {
    const subDirectory = this.getResourceSubDirectory(resourceId);
    return this.fileStorageService.getFilePath(subDirectory, filename);
  }

  getPublicPath(resourceId: number, filename: string | null): string | null {
    if (filename === null) {
      return null;
    }
    const subDirectory = this.getResourceSubDirectory(resourceId);
    return this.fileStorageService.getPublicPath(subDirectory, filename);
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
