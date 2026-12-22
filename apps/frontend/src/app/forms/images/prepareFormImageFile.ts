import { FORM_IMAGE_MAX_EDGE } from '@attraccess/application-models';
import { ALLOWED_MIME_TYPES } from '../../../components/imageUpload';
import { processImageWithAutoScale } from '../../../components/imageUpload/imageProcessing';
import { ImageUploadProblemError } from './imageUploadProblem';

/** Larger photos are shrunk before the upload, to send less. This is not the server's limit, which only it knows. */
const SHRINK_ABOVE_BYTES = 10 * 1024 * 1024;

/** The size aimed at when a photo is shrunk. */
const SHRUNK_BYTES = 1024 * 1024;

const isAllowedType = (type: string) => (ALLOWED_MIME_TYPES as readonly string[]).includes(type);

/** A smaller version of the photo, in the size the server stores; null when this browser cannot make one. */
export async function shrinkFormImageFile(file: File): Promise<File | null> {
  try {
    const scaled = await processImageWithAutoScale(file, {
      maxWidth: FORM_IMAGE_MAX_EDGE,
      maxHeight: FORM_IMAGE_MAX_EDGE,
      maxBytes: SHRUNK_BYTES,
      output: 'jpeg',
    });
    return scaled.size < file.size ? scaled : null;
  } catch {
    return null;
  }
}

/**
 * Checks a picked photo before it is uploaded. A very large JPEG, PNG or WebP is shrunk in the browser first; anything
 * else goes up as it is, since the server processes every image anyway and decides what is too large.
 */
export async function prepareFormImageFile(file: File): Promise<File> {
  if (!isAllowedType(file.type)) throw new ImageUploadProblemError({ kind: 'type' });
  if (file.size <= SHRINK_ABOVE_BYTES) return file;
  return (await shrinkFormImageFile(file)) ?? file;
}
