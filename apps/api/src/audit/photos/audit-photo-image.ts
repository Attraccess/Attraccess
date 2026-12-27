import { BadRequestException } from '@nestjs/common';
import { AUDIT_PHOTO_MAX_EDGE } from '@attraccess/application-models';
import { imageProcessingSlot, JPEG_QUALITY, openUploadedImage } from '../../common/images/uploaded-image';

/** Decodes and encodes a photo again: upright, without any metadata and at most AUDIT_PHOTO_MAX_EDGE pixels long. */
export function processAuditPhoto(input: Buffer): Promise<Buffer> {
  return imageProcessingSlot(async () => {
    try {
      const source = openUploadedImage(input);
      if ((await source.metadata()).format !== 'jpeg') throw new Error('not a JPEG image');
      return await source
        .rotate()
        .resize({ width: AUDIT_PHOTO_MAX_EDGE, height: AUDIT_PHOTO_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: JPEG_QUALITY })
        .toBuffer();
    } catch {
      throw new BadRequestException('The file is not a readable JPEG image.');
    }
  });
}
