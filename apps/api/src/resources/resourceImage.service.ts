import { Injectable } from '@nestjs/common';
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
  constructor(private readonly fileStorageService: FileStorageService, private readonly configService: ConfigService) {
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
    await this.fileStorageService.deleteFile(subDirectory, filename + FOCUS_SIDECAR_SUFFIX);
  }

  /** The small file kept next to an image; null when there is none. */
  async readSidecar(resourceId: number, filename: string): Promise<string | null> {
    try {
      return await fs.readFile(await this.sidecarPath(resourceId, filename), 'utf8');
    } catch {
      return null;
    }
  }

  /** Written whole or not at all, and only while the image still exists. */
  async writeSidecar(resourceId: number, filename: string, content: string): Promise<void> {
    const target = await this.sidecarPath(resourceId, filename);
    const temporary = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temporary, content, { mode: 0o644 });
    await fs.rename(temporary, target);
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
