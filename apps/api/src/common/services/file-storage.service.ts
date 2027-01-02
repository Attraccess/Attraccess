import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import type { Sharp } from 'sharp';
import { FileUploadValidationError } from '../errors/file-upload-validation.error';
import { StorageConfigType, AllowedMimeType } from '../../config/storage.config';
import { FileUpload } from '../types/file-upload.types';
import {
  type AcceptedImageFormat,
  IMAGE_ENCODE_TIMEOUT_SECONDS,
  imageProcessingSlot,
  isAcceptedImageFormat,
  JPEG_QUALITY,
  MAX_INPUT_PIXELS,
  MAX_STORED_IMAGE_PIXELS,
  openUploadedImage,
} from '../images/uploaded-image';
import { serverSettings } from '../../settings/server-settings';

/**
 * How each accepted format is saved again: in the same format (PNG keeps its transparency), with the extension of
 * that format. The client's file name is never used.
 */
const REENCODING: Record<AcceptedImageFormat, { extension: string; encode: (image: Sharp) => Sharp }> = {
  jpeg: { extension: '.jpg', encode: (image) => image.jpeg({ quality: JPEG_QUALITY }) },
  png: { extension: '.png', encode: (image) => image.png() },
  webp: { extension: '.webp', encode: (image) => image.webp() },
};

class FileNotFoundError extends NotFoundException {
  constructor(filePath: string) {
    super('FileNotFoundError', {
      description: `File with path "${filePath}" not found`,
    });
  }
}

@Injectable()
export class FileStorageService implements OnModuleInit {
  private readonly logger = new Logger(FileStorageService.name);
  private readonly storageConfig: StorageConfigType;

  constructor(private readonly configService: ConfigService) {
    const storageConf = this.configService.get<StorageConfigType>('storage');
    if (!storageConf) {
      this.logger.error('Storage configuration not found. FileStorageService may not work correctly.');
      throw new Error("Storage configuration ('storage') not found. Check ConfigModule setup.");
    }

    this.storageConfig = storageConf;
  }

  async onModuleInit() {
    await this.ensureStorageDirectory();
  }

  private async ensureStorageDirectory() {
    try {
      await fs.access(this.storageConfig.cdn.root);
    } catch {
      await fs.mkdir(this.storageConfig.cdn.root, { recursive: true, mode: 0o755 });
      this.logger.log(`Created directory: ${this.storageConfig.cdn.root}`);
    }
  }

  protected generateUniqueFilename(ext: string): string {
    const randomBytes = crypto.randomBytes(16).toString('hex');
    const timestamp = Date.now();
    return `${timestamp}_${randomBytes}${ext}`;
  }

  protected async validateFile(
    file: FileUpload,
    options?: { maxSize?: number; allowedTypes?: AllowedMimeType[] },
  ): Promise<void> {
    const maxSize = options?.maxSize ?? serverSettings().maxFileSizeBytes;
    const allowedTypes = options?.allowedTypes ?? this.storageConfig.allowedMimeTypes;

    // Check file size
    if (file.size > maxSize) {
      throw new FileUploadValidationError(`File size exceeds maximum allowed size of ${maxSize} bytes`);
    }

    // Check MIME type
    if (!allowedTypes.includes(file.mimetype as AllowedMimeType)) {
      throw new FileUploadValidationError(
        `File type ${file.mimetype} is not allowed. Allowed types: ${allowedTypes.join(', ')}`,
      );
    }
  }

  /** Resolves a storage path and refuses anything outside the CDN root. */
  private resolveInStorage(...segments: string[]): string {
    const root = path.resolve(this.storageConfig.cdn.root);
    const resolved = path.resolve(root, ...segments);
    if (!resolved.startsWith(root + path.sep)) {
      throw new FileNotFoundError(segments[segments.length - 1]);
    }
    return resolved;
  }

  /**
   * Decodes an uploaded picture and saves it again in the format it really has: upright by its EXIF orientation,
   * without any metadata (GPS included), PNG transparency kept. Anything that does not decode as a JPEG, PNG or WebP
   * image is refused, so only real pictures are ever stored under the public CDN, and so is one larger than
   * {@link MAX_STORED_IMAGE_PIXELS}.
   */
  private reencodeImage(input: Buffer): Promise<{ buffer: Buffer; extension: string }> {
    return this.reencoded(input, MAX_STORED_IMAGE_PIXELS, (format) => REENCODING[format]);
  }

  private reencoded(
    input: Buffer,
    maxPixels: number,
    encodingOf: (format: AcceptedImageFormat) => { extension: string; encode: (image: Sharp) => Sharp },
  ): Promise<{ buffer: Buffer; extension: string }> {
    return imageProcessingSlot(async () => {
      try {
        const source = openUploadedImage(input, maxPixels);
        const { format } = await source.metadata();
        if (!isAcceptedImageFormat(format)) {
          throw new FileUploadValidationError('The file is not a JPEG, PNG or WebP image.');
        }
        // No withMetadata(): sharp then drops EXIF, XMP, IPTC and ICC data. rotate() applies the orientation first.
        const { extension, encode } = encodingOf(format);
        const encoded = encode(source.rotate()).timeout({ seconds: IMAGE_ENCODE_TIMEOUT_SECONDS });
        return { buffer: await encoded.toBuffer(), extension };
      } catch (error) {
        if (error instanceof FileUploadValidationError) throw error;
        throw new FileUploadValidationError('The file is not a readable JPEG, PNG or WebP image.');
      }
    });
  }

  async saveFile(file: FileUpload, subDirectory: string): Promise<string> {
    await this.validateFile(file);

    return this.store(subDirectory, () => this.reencodeImage(file.buffer));
  }

  private async store(
    subDirectory: string,
    encoded: () => Promise<{ buffer: Buffer; extension: string }>,
  ): Promise<string> {
    const targetDir = this.resolveInStorage(subDirectory);
    const { buffer, extension } = await encoded();
    const secureFilename = this.generateUniqueFilename(extension);
    await fs.mkdir(targetDir, { recursive: true, mode: 0o755 });
    await fs.writeFile(this.resolveInStorage(subDirectory, secureFilename), buffer, { mode: 0o644 });
    return secureFilename;
  }

  /**
   * A small copy of a picture, at most `maxEdge` pixels on its longest side, as WebP (transparency kept) without any
   * metadata. Takes the same formats as {@link saveFile}, but any phone photo: only the small copy is kept.
   */
  async saveThumbnail(input: Buffer, subDirectory: string, maxEdge: number): Promise<string> {
    const small = (source: Sharp) =>
      source.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).webp();
    return this.store(subDirectory, () =>
      this.reencoded(input, MAX_INPUT_PIXELS, () => ({ extension: '.webp', encode: small })),
    );
  }

  /** An uploaded file, checked like {@link saveFile} checks it, stored as a thumbnail. */
  async saveUploadedThumbnail(file: FileUpload, subDirectory: string, maxEdge: number): Promise<string> {
    await this.validateFile(file);
    return this.saveThumbnail(file.buffer, subDirectory, maxEdge);
  }

  /** Throws when the storage cannot say, as when it is not readable: such a file is not lost. */
  async exists(subDirectory: string, filename: string): Promise<boolean> {
    try {
      await fs.access(this.resolveInStorage(subDirectory, filename));
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }

  async deleteFile(subDirectory: string, filename: string): Promise<void> {
    const filePath = this.resolveInStorage(subDirectory, filename);

    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  async getFilePath(subDirectory: string, filename: string): Promise<string> {
    const filePath = this.resolveInStorage(subDirectory, filename);

    try {
      await fs.access(filePath);
      return filePath;
    } catch {
      throw new FileNotFoundError(filename);
    }
  }

  getPublicPath(subDirectory: string, filename: string): string {
    return `${this.storageConfig.cdn.serveRoot}/${subDirectory}/${filename}`;
  }
}
