import sharp from 'sharp';

/** A whole-pixel rectangle of the upright (EXIF-rotated) picture. */
export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How a picture is made to fit: scaled down as a whole, or cut to the rectangle and scaled to exactly the size. */
export type ReaderFit =
  { kind: 'inside'; width: number; height: number } | { kind: 'crop'; rect: CropRect; width: number; height: number };

export interface ReaderJpeg {
  /** Baseline JPEG, the only kind the reader decodes. */
  jpeg: Buffer;
  width: number;
  height: number;
}

export interface ReaderJpegLimits {
  maxInputPixels: number;
  maxBytes: number;
}

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Tried in turn until the picture fits the byte cap. */
const JPEG_QUALITIES = [82, 60, 35];

// Pictures are processed once each: sharp's operation cache would only hold memory.
sharp.cache(false);

/** Opens a JPEG, PNG or WebP picture. Throws for everything else, also for animations. */
export async function openReaderPicture(file: Buffer, maxInputPixels: number) {
  const source = sharp(file, { failOn: 'error', limitInputPixels: maxInputPixels });
  const metadata = await source.metadata();
  if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) throw new Error('not a JPEG, PNG or WebP picture');
  if ((metadata.pages ?? 1) > 1) throw new Error('an animated picture');
  return { source, metadata };
}

/** Size of the picture as it is shown, after its EXIF orientation is applied. */
export function uprightSize({ width = 0, height = 0, orientation }: sharp.Metadata): { width: number; height: number } {
  return orientation !== undefined && orientation >= 5 ? { width: height, height: width } : { width, height };
}

/**
 * The one way every reader picture is encoded: upright, on white where it is transparent, sRGB, baseline JPEG with
 * 4:2:0 chroma, at the highest quality that stays under the byte cap. Throws when even the lowest is too large.
 */
export async function toReaderJpeg(file: Buffer, fit: ReaderFit, limits: ReaderJpegLimits): Promise<ReaderJpeg> {
  const { source } = await openReaderPicture(file, limits.maxInputPixels);
  // rotate() first: extract() then cuts the upright picture, whatever its EXIF orientation says.
  const upright = source.rotate();
  const scaled = (
    fit.kind === 'crop'
      ? upright.extract(fit.rect).resize({ width: fit.width, height: fit.height, fit: 'fill' })
      : upright.resize({ width: fit.width, height: fit.height, fit: 'inside', withoutEnlargement: true })
  )
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb');
  for (const quality of JPEG_QUALITIES) {
    const { data, info } = await scaled
      .clone()
      .jpeg({ quality, progressive: false, chromaSubsampling: '4:2:0' })
      .toBuffer({ resolveWithObject: true });
    if (data.length <= limits.maxBytes) return { jpeg: data, width: info.width, height: info.height };
  }
  throw new Error('too large');
}

/** Bytes of a picture in one message; base64 makes it 16 KiB. */
export const READER_IMAGE_CHUNK_BYTES = 12 * 1024;

/**
 * One piece of a picture as the reader's chunked picture requests (GET_DOCUMENTATION_IMAGE, GET_RESOURCE_IMAGE)
 * answer it, or null for an offset outside the picture.
 */
export function readerImageChunk(image: ReaderJpeg, offset: unknown) {
  if (!Number.isInteger(offset) || (offset as number) < 0 || (offset as number) >= image.jpeg.length) return null;
  const start = offset as number;
  return {
    offset: start,
    size: image.jpeg.length,
    width: image.width,
    height: image.height,
    data: image.jpeg.subarray(start, start + READER_IMAGE_CHUNK_BYTES).toString('base64'),
  };
}
