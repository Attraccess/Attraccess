// Checks what a printer hands out as a camera picture.
import type { CameraImage } from '../contract';
import { MAX_CAMERA_BYTES } from '../contract';

/** The image with the type its first bytes show; null when it is no JPEG, PNG or WebP or is too large. */
export function cameraImage(data: Buffer): CameraImage | null {
  if (data.length === 0 || data.length > MAX_CAMERA_BYTES) return null;
  if (data[0] === 0xff && data[1] === 0xd8) return { contentType: 'image/jpeg', data };
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { contentType: 'image/png', data };
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP')
    return { contentType: 'image/webp', data };
  return null;
}
