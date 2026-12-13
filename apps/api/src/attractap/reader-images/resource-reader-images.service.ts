import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { Injectable, Logger } from '@nestjs/common';
import { limitConcurrency } from '../../resources/forms/images/form-image-processor';
import { ResourceImageService } from '../../resources/resourceImage.service';
import { cropAround, type FocusBox } from './crop';
import { ReaderImageCache, type CacheEntryControl } from './reader-image-cache';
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
export function resourceImageVersion(
  imageFilename: string | null | undefined,
  specVersion: number = RESOURCE_IMAGE_SPEC_VERSION,
): string {
  if (!imageFilename) return '';
  return createHash('sha256').update(`${imageFilename}\n${specVersion}`).digest('base64url').slice(0, 8);
}

const MAX_INPUT_PIXELS = 50_000_000;
const CACHE_BYTES = 8 * 1024 * 1024;
/** A picture that failed is tried again after this. */
const FAILURE_TTL_MS = 60_000;
/**
 * Where the model could not tell (busy, failed, too slow), the picture is cut from the centre and made again after
 * this, and the model is not asked about the same picture again before: the variants asked for together agree.
 */
const UNKNOWN_FOCUS_TTL_MS = 60_000;

const processingSlot = limitConcurrency(1);

/**
 * Pictures of resources for the Touch readers, made from the stored upload (never from an address): cut around the
 * main object the model found, scaled to the size of the variant, and kept in memory. Nothing but the focus box (a
 * small file next to the original) is stored.
 */
@Injectable()
export class ResourceReaderImagesService {
  private readonly logger = new Logger(ResourceReaderImagesService.name);
  private readonly cache = new ReaderImageCache<ReaderJpeg>({
    maxBytes: CACHE_BYTES,
    ttlMs: Number.POSITIVE_INFINITY,
    failureTtlMs: FAILURE_TTL_MS,
  });
  private readonly looking = new Map<string, Promise<FocusBox | null | undefined>>();
  /** Pictures the model could not tell about lately, until when. */
  private readonly unknown = new Map<string, number>();

  constructor(
    private readonly images: ResourceImageService,
    private readonly focus: FocusDetector,
  ) {}

  /** Null when the resource has no picture or it cannot be shown. */
  load(resourceId: number, imageFilename: string, variant: ResourceImageVariant): Promise<ReaderJpeg | null> {
    const key = `${resourceId}/${imageFilename}/${RESOURCE_IMAGE_SPEC_VERSION}/${variant}`;
    return this.cache.load(key, (entry) => this.make(resourceId, imageFilename, variant, entry));
  }

  /** One at a time, from reading the original to the JPEG: a queue of requests holds no originals in memory. */
  private make(
    resourceId: number,
    imageFilename: string,
    variant: ResourceImageVariant,
    entry: CacheEntryControl,
  ): Promise<ReaderJpeg | null> {
    return processingSlot(async () => {
      try {
        const file = await readFile(await this.images.getImagePath(resourceId, imageFilename));
        const box = await this.focusBox(resourceId, imageFilename, file);
        if (box === undefined) entry.expireIn(UNKNOWN_FOCUS_TTL_MS);
        const { width, height, maxBytes } = RESOURCE_IMAGE_VARIANTS[variant];
        const { metadata } = await openReaderPicture(file, MAX_INPUT_PIXELS);
        const rect = cropAround(uprightSize(metadata), width / height, box ?? null);
        return await toReaderJpeg(
          file,
          { kind: 'crop', rect, width, height },
          { maxInputPixels: MAX_INPUT_PIXELS, maxBytes },
        );
      } catch (error) {
        this.logger.warn(`Picture of resource ${resourceId} not available: ${(error as Error).message}`);
        return null;
      }
    });
  }

  /**
   * From the file next to the original; found by the model once, when there is none. Null: nothing stands out;
   * undefined: the model could not tell. Both crop from the centre.
   */
  private focusBox(resourceId: number, imageFilename: string, file: Buffer): Promise<FocusBox | null | undefined> {
    const key = `${resourceId}/${imageFilename}`;
    let looking = this.looking.get(key);
    if (!looking) {
      looking = this.findFocusBox(key, resourceId, imageFilename, file).finally(() => this.looking.delete(key));
      this.looking.set(key, looking);
    }
    return looking;
  }

  private async findFocusBox(
    key: string,
    resourceId: number,
    imageFilename: string,
    file: Buffer,
  ): Promise<FocusBox | null | undefined> {
    const stored = parseSidecar(await this.images.readSidecar(resourceId, imageFilename));
    if (stored !== undefined) return stored;
    const now = Date.now();
    if ((this.unknown.get(key) ?? 0) > now) return undefined;
    this.unknown.delete(key);
    const box = await this.focus.detect(file);
    // Only an answer is kept: where the model could not tell, a later request tries again.
    if (box === undefined) {
      for (const [other, until] of this.unknown) if (until <= now) this.unknown.delete(other);
      this.unknown.set(key, Date.now() + UNKNOWN_FOCUS_TTL_MS);
      return undefined;
    }
    await this.images
      .writeSidecar(resourceId, imageFilename, JSON.stringify({ version: 1, box }))
      .catch((error: Error) => this.logger.debug(`Focus box of resource ${resourceId} not stored: ${error.message}`));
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
