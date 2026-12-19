import sharp, { type Sharp } from 'sharp';

/** The image formats an upload may decode as; the decoder decides, not the declared MIME type. */
export type AcceptedImageFormat = 'jpeg' | 'png' | 'webp';
const ACCEPTED_FORMATS: ReadonlySet<string> = new Set<AcceptedImageFormat>(['jpeg', 'png', 'webp']);
/** 50 megapixels: more than any phone camera, and a bound on the memory one decode takes. */
export const MAX_INPUT_PIXELS = 50_000_000;
/**
 * 16 megapixels for pictures stored as they are (logos, resource pictures): they are re-encoded at full size, so this
 * bounds the memory one upload takes to about 200 MB. The web app scales these pictures to 800 px before upload.
 */
export const MAX_STORED_IMAGE_PIXELS = 16_000_000;
/** An encode still running after this is stopped, so one upload cannot hold a processing slot for long. */
export const IMAGE_ENCODE_TIMEOUT_SECONDS = 10;
export const JPEG_QUALITY = 85;
/** Images processed at the same time; the rest wait, so a few uploads cannot take every libuv thread or the RAM. */
export const IMAGE_PROCESSING_SLOTS = 2;

// Uploads are processed once each: sharp's operation cache would only hold memory.
sharp.cache(false);

/** A counting semaphore: at most `slots` tasks run at once, the others wait in order. */
export function limitConcurrency(slots: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= slots) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await task();
    } finally {
      // The slot passes straight to the next waiter, so `running` only drops when nobody waits.
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

/** The one pool every uploaded image is decoded in (form photos, logos, resource pictures). */
export const imageProcessingSlot = limitConcurrency(IMAGE_PROCESSING_SLOTS);

/** A decoder for uploaded bytes that fails on corrupt data and on more than `maxPixels` pixels. */
export function openUploadedImage(input: Buffer, maxPixels = MAX_INPUT_PIXELS): Sharp {
  return sharp(input, { failOn: 'error', limitInputPixels: maxPixels });
}

export function isAcceptedImageFormat(format: string | undefined): format is AcceptedImageFormat {
  return format !== undefined && ACCEPTED_FORMATS.has(format);
}
