import { BadRequestException } from '@nestjs/common';
import { AUDIT_PHOTO_MAX_EDGE } from '@attraccess/application-models';
import {
  IMAGE_ENCODE_TIMEOUT_SECONDS,
  imageProcessingSlot,
  JPEG_QUALITY,
  openUploadedImage,
} from '../../common/images/uploaded-image';

/** Twice what the app sends at most. Any iPad may register, so nobody gets to use much memory here. */
const MAX_PHOTO_PIXELS = 2 * AUDIT_PHOTO_MAX_EDGE ** 2;

/** Decodes and encodes a photo again: upright, without any metadata and at most AUDIT_PHOTO_MAX_EDGE pixels long. */
export function processAuditPhoto(input: Buffer): Promise<Buffer> {
  return imageProcessingSlot(async () => {
    try {
      const source = openUploadedImage(input, MAX_PHOTO_PIXELS);
      if ((await source.metadata()).format !== 'jpeg') throw new Error('not a JPEG image');
      return await source
        .rotate()
        .resize({ width: AUDIT_PHOTO_MAX_EDGE, height: AUDIT_PHOTO_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: JPEG_QUALITY })
        .timeout({ seconds: IMAGE_ENCODE_TIMEOUT_SECONDS })
        .toBuffer();
    } catch {
      throw new BadRequestException('The file is not a readable JPEG image.');
    }
  });
}
