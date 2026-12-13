import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { downloadFromPublicInternet } from '../../../../common/net/public-download';
import { limitConcurrency } from '../../../../resources/forms/images/form-image-processor';

/** Width of the text column on the reader, in pixels. */
export const DOCUMENTATION_IMAGE_WIDTH = 440;
/** A taller picture is scaled down further: the reader keeps it unpacked in memory. */
export const DOCUMENTATION_IMAGE_MAX_HEIGHT = 660;

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
const DOWNLOAD_LIMITS = { maxBytes: 8 * 1024 * 1024, timeoutMs: 10_000, maxRedirects: 3 };
const MAX_INPUT_PIXELS = 40_000_000;
/** What one picture may take on the way to the reader. */
const MAX_OUTPUT_BYTES = 160 * 1024;
const CACHE_BYTES = 16 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60_000;
/** A picture that failed is tried again after this, so a reader cannot make the server hammer a dead address. */
const FAILURE_TTL_MS = 60_000;

export interface DocumentationImage {
  /** Baseline JPEG, the only kind the reader decodes. */
  jpeg: Buffer;
  width: number;
  height: number;
}

interface CacheEntry {
  image: Promise<DocumentationImage | null>;
  settled?: DocumentationImage | null;
  bytes: number;
  expiresAt: number;
}

const downloadSlot = limitConcurrency(4);
const processingSlot = limitConcurrency(1);

/**
 * Pictures of a machine's documentation, scaled down for the readers. They are fetched from public internet addresses
 * only, because whoever edits a machine chooses the address and the server would fetch it from inside the network.
 */
@Injectable()
export class DocumentationImagesService {
  private readonly logger = new Logger(DocumentationImagesService.name);
  private readonly cache = new Map<string, CacheEntry>();

  /** Null when the picture cannot be shown: unreachable, too large, animated, not a picture, not a public address. */
  load(url: string): Promise<DocumentationImage | null> {
    const now = Date.now();
    const known = this.cache.get(url);
    if (known && known.expiresAt > now) {
      // Most recently used last.
      this.cache.delete(url);
      this.cache.set(url, known);
      return known.image;
    }
    const entry: CacheEntry = { image: this.fetch(url), bytes: 0, expiresAt: now + CACHE_TTL_MS };
    this.cache.set(url, entry);
    void entry.image.then((image) => {
      entry.settled = image;
      entry.bytes = image?.jpeg.length ?? 0;
      if (!image) entry.expiresAt = Date.now() + FAILURE_TTL_MS;
      this.evict();
    });
    return entry.image;
  }

  /** Size of a picture already loaded, so its space can be reserved; null when it failed; undefined when unknown. */
  peek(url: string): Pick<DocumentationImage, 'width' | 'height'> | null | undefined {
    const known = this.cache.get(url);
    return known && known.expiresAt > Date.now() ? known.settled : undefined;
  }

  private evict(): void {
    const now = Date.now();
    let total = 0;
    for (const [url, entry] of [...this.cache].reverse()) {
      total += entry.bytes;
      if (entry.settled !== undefined && (total > CACHE_BYTES || entry.expiresAt <= now)) this.cache.delete(url);
    }
  }

  private async fetch(url: string): Promise<DocumentationImage | null> {
    try {
      const file = await downloadSlot(() => downloadFromPublicInternet(url, DOWNLOAD_LIMITS));
      return await processingSlot(() => toReaderImage(file));
    } catch (error) {
      this.logger.warn(`Documentation picture ${loggableAddress(url)} not available: ${(error as Error).message}`);
      return null;
    }
  }
}

/** The address for the log, without its query and credentials, which may carry a key. */
function loggableAddress(address: string): string {
  if (!URL.canParse(address)) return '(invalid address)';
  const { protocol, host, pathname } = new URL(address);
  return `${protocol}//${host}${pathname}`;
}

/** Scales a JPEG, PNG or WebP picture to the reader's width. Throws for everything else, also for animations. */
export async function toReaderImage(file: Buffer): Promise<DocumentationImage> {
  const source = sharp(file, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS });
  const { format, pages } = await source.metadata();
  if (!format || !ACCEPTED_FORMATS.has(format)) throw new Error('not a JPEG, PNG or WebP picture');
  if ((pages ?? 1) > 1) throw new Error('an animated picture');
  const scaled = source
    .rotate()
    .resize({
      width: DOCUMENTATION_IMAGE_WIDTH,
      height: DOCUMENTATION_IMAGE_MAX_HEIGHT,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb');
  for (const quality of [82, 60, 35]) {
    const { data, info } = await scaled
      .clone()
      .jpeg({ quality, progressive: false, chromaSubsampling: '4:2:0' })
      .toBuffer({ resolveWithObject: true });
    if (data.length <= MAX_OUTPUT_BYTES) return { jpeg: data, width: info.width, height: info.height };
  }
  throw new Error('too large');
}
