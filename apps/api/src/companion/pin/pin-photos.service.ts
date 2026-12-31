// The photos an iPad took after a wrong PIN. The app first asks on its signed-in connection, and gets a token for one
// upload over HTTP: that needs no check of the slow device token, and any API node can take the upload.
import { type AuditPhotoRecord, takesPinPhotos } from '@attraccess/application-models';
import { GoneException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { AuditPhotoFileStorage } from '../../audit/photos/audit-photo-file-storage';
import { processAuditPhoto } from '../../audit/photos/audit-photo-image';
import { AUDIT_PHOTO_STORE, type AuditPhotoStore } from '../../audit/photos/audit-photo-store.port';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../companion-device.port';
import { PinPhotoSettingsService } from './pin-photo-settings.service';
import type { CompanionPinPhotoAnswerDto, CompanionPinPhotoDto } from './pin.dto';

/** How long after the server allowed an upload it may start. */
export const PIN_PHOTO_UPLOAD_MS = 5 * 60_000;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

export interface AllowedUpload {
  tokenHash: string;
  /** The photo arrived already: the app only missed the answer. */
  isStored: boolean;
}

@Injectable()
export class PinPhotosService {
  private readonly logger = new Logger(PinPhotosService.name);

  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    @Inject(AUDIT_PHOTO_STORE) private readonly photos: AuditPhotoStore,
    private readonly files: AuditPhotoFileStorage,
    private readonly settings: PinPhotoSettingsService,
  ) {}

  /** The app has a photo, or says why it has none. Never rejects. */
  async offered(deviceId: number, body: CompanionPinPhotoDto): Promise<CompanionPinPhotoAnswerDto> {
    const { eventId, camera, problem } = body;
    const photo = { operationId: eventId.toLowerCase(), camera, deviceId };
    try {
      if (problem) await this.photos.giveUp(photo, problem);
      else if (!(await this.isWanted(deviceId))) await this.photos.giveUp(photo, 'switched_off');
      else {
        const token = randomBytes(32).toString('base64url');
        const until = new Date(Date.now() + PIN_PHOTO_UPLOAD_MS);
        if (await this.photos.allowUpload(photo, hashOf(token), until))
          return { eventId, camera, status: 'upload', token };
      }
      return { eventId, camera, status: 'done' };
    } catch (error) {
      this.logger.error(`Device ${deviceId} could not offer a photo: ${(error as Error).message}`);
      return { eventId, camera, status: 'later' };
    }
  }

  /** Before the body is read. 404 for an unknown or used-up token, 410 when photos were switched off meanwhile. */
  async admit(token: string): Promise<AllowedUpload> {
    const tokenHash = hashOf(token);
    const photo = await this.photos.findByUploadToken(tokenHash);
    if (!photo || photo.state === 'missing' || !photo.uploadUntil || photo.uploadUntil < new Date())
      throw new NotFoundException('This upload is not allowed (any more)');
    if (photo.state === 'stored') return { tokenHash, isStored: true };
    await this.requireWanted(photo);
    return { tokenHash, isStored: false };
  }

  async receive({ tokenHash }: AllowedUpload, data: Buffer): Promise<void> {
    const image = await processAuditPhoto(data);
    // Somebody may have switched photos off while this one was on its way.
    const photo = await this.photos.findByUploadToken(tokenHash);
    if (!photo) throw new NotFoundException('This upload is not allowed (any more)');
    if (photo.state === 'waiting') await this.requireWanted(photo);
    const filename = await this.files.write(image);
    // Without an answer of the database the file stays: it may have been stored. If not, the clean-up removes it.
    const isStored = await this.photos.store(tokenHash, { filename, size: image.length });
    // The same photo arrived twice at once.
    if (!isStored) await this.files.remove(filename);
  }

  private async requireWanted(photo: AuditPhotoRecord): Promise<void> {
    if (await this.isWanted(photo.deviceId)) return;
    await this.photos.giveUp(photo, 'switched_off');
    throw new GoneException('Photos were switched off');
  }

  private async isWanted(deviceId: number): Promise<boolean> {
    const device = await this.devices.findDevice(deviceId);
    return !!device && takesPinPhotos(await this.settings.of(device));
  }
}
