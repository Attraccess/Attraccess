import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { Injectable, Logger } from '@nestjs/common';
import { limitConcurrency } from '../../resources/forms/images/form-image-processor';
import { ResourceImageService } from '../../resources/resourceImage.service';
import { cropAround, type FocusBox } from './crop';
import { FocusDetector } from './focus-detector';
import { openReaderPicture, toReaderJpeg, uprightSize, type ReaderJpeg } from './reader-jpeg';

/** The pictures a reader asks for, with the size of each and the most a picture of it may take. */
export const RESOURCE_IMAGE_VARIANTS = {
  /** A row of the resource list. */
  thumb: { width: 72, height: 72, maxBytes: 16 * 1024 },
  /** The round frame of the result "usage started"; the reader masks it round. */
  badge: { width: 136, height: 136, maxBytes: 32 * 1024 },
  /** The header of the details. */
  banner: { width: 480, height: 190, maxBytes: 96 * 1024 },
  /** The background of the lock screen of one resource. */
  background: { width: 480, height: 480, maxBytes: 128 * 1024 },
} as const;
export type ResourceImageVariant = keyof typeof RESOURCE_IMAGE_VARIANTS;

export function isResourceImageVariant(value: unknown): value is ResourceImageVariant {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RESOURCE_IMAGE_VARIANTS, value);
}

/** Change it when the sizes or the way the pictures are cut change: readers then load their pictures again. */
export const RESOURCE_IMAGE_SPEC_VERSION = 1;

/** What the resource list tells a reader about a resource's picture; empty without one. */
export function resourceImageVersion(imageFilename: string | null | undefined): string {
  if (!imageFilename) return '';
  return createHash('sha256')
    .update(`${imageFilename}\n${RESOURCE_IMAGE_SPEC_VERSION}`)
    .digest('base64url')
    .slice(0, 8);
}

const MAX_INPUT_PIXELS = 50_000_000;
const CACHE_BYTES = 8 * 1024 * 1024;
/** A picture that failed is tried again after this. */
const FAILURE_TTL_MS = 60_000;

interface CacheEntry {
  image: Promise<ReaderJpeg | null>;
  bytes: number;
  expiresAt: number;
}

const processingSlot = limitConcurrency(1);

/**
 * Pictures of resources for the Touch readers, made from the stored upload (never from an address): cut around the
 * main object the model found, scaled to the size of the variant, and kept in memory. Nothing but the focus box (a
 * small file next to the original) is stored.
 */
@Injectable()
export class ResourceReaderImagesService {
  private readonly logger = new Logger(ResourceReaderImagesService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly looking = new Map<string, Promise<FocusBox | null | undefined>>();

  constructor(
    private readonly images: ResourceImageService,
    private readonly focus: FocusDetector,
  ) {}

  /** Null when the resource has no picture or it cannot be shown. */
  load(resourceId: number, imageFilename: string, variant: ResourceImageVariant): Promise<ReaderJpeg | null> {
    const key = `${resourceId}/${imageFilename}/${RESOURCE_IMAGE_SPEC_VERSION}/${variant}`;
    const now = Date.now();
    const known = this.cache.get(key);
    if (known && known.expiresAt > now) {
      // Most recently used last.
      this.cache.delete(key);
      this.cache.set(key, known);
      return known.image;
    }
    const entry: CacheEntry = {
      image: this.make(resourceId, imageFilename, variant),
      bytes: 0,
      expiresAt: Number.POSITIVE_INFINITY,
    };
    this.cache.set(key, entry);
    void entry.image.then((image) => {
      entry.bytes = image?.jpeg.length ?? 0;
      if (!image) entry.expiresAt = Date.now() + FAILURE_TTL_MS;
      this.evict();
    });
    return entry.image;
  }

  private evict(): void {
    let total = 0;
    for (const [key, entry] of [...this.cache].reverse()) {
      total += entry.bytes;
      if (total > CACHE_BYTES) this.cache.delete(key);
    }
  }

  private async make(
    resourceId: number,
    imageFilename: string,
    variant: ResourceImageVariant,
  ): Promise<ReaderJpeg | null> {
    try {
      const file = await readFile(await this.images.getImagePath(resourceId, imageFilename));
      const box = await this.focusBox(resourceId, imageFilename, file);
      const { width, height, maxBytes } = RESOURCE_IMAGE_VARIANTS[variant];
      return await processingSlot(async () => {
        const { metadata } = await openReaderPicture(file, MAX_INPUT_PIXELS);
        const rect = cropAround(uprightSize(metadata), width / height, box);
        return toReaderJpeg(
          file,
          { kind: 'crop', rect, width, height },
          { maxInputPixels: MAX_INPUT_PIXELS, maxBytes },
        );
      });
    } catch (error) {
      this.logger.warn(`Picture of resource ${resourceId} not available: ${(error as Error).message}`);
      return null;
    }
  }

  /** From the file next to the original; found by the model once, when there is none. Null: centre crop. */
  private focusBox(resourceId: number, imageFilename: string, file: Buffer): Promise<FocusBox | null> {
    const key = `${resourceId}/${imageFilename}`;
    let looking = this.looking.get(key);
    if (!looking) {
      looking = this.findFocusBox(resourceId, imageFilename, file).finally(() => this.looking.delete(key));
      this.looking.set(key, looking);
    }
    return looking.then((box) => box ?? null);
  }

  private async findFocusBox(
    resourceId: number,
    imageFilename: string,
    file: Buffer,
  ): Promise<FocusBox | null | undefined> {
    const stored = parseSidecar(await this.images.readSidecar(resourceId, imageFilename));
    if (stored !== undefined) return stored;
    const box = await this.focus.detect(file);
    // Only an answer is kept: where the model could not tell, a later request tries again.
    if (box !== undefined) {
      await this.images
        .writeSidecar(resourceId, imageFilename, JSON.stringify({ version: 1, box }))
        .catch((error: Error) => this.logger.debug(`Focus box of resource ${resourceId} not stored: ${error.message}`));
    }
    return box;
  }
}

/** The box stored next to an image; undefined for no file or one that is not ours. */
function parseSidecar(content: string | null): FocusBox | null | undefined {
  if (!content) return undefined;
  try {
    const { version, box } = JSON.parse(content) as { version?: unknown; box?: Partial<FocusBox> | null };
    if (version !== 1) return undefined;
    if (box === null) return null;
    const { x0, y0, x1, y1 } = box ?? {};
    const fractions = [x0, y0, x1, y1];
    if (fractions.some((value) => typeof value !== 'number' || !(value >= 0 && value <= 1)) || x1 <= x0 || y1 <= y0) {
      return undefined;
    }
    return { x0, y0, x1, y1 };
  } catch {
    return undefined;
  }
}
