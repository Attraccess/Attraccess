import { BadGatewayException, BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import type { FileUpload } from '../../common/types/file-upload.types';
import { auditedLine } from '../audited-line';
import { DeviceLookupService } from '../directory/device-lookup.service';
import type { UploadKey } from './device-picture-store.port';
import { DevicePictureService } from './device-picture.service';

/** An administrator's own picture for one device, checked and written to the audit log. */
@Injectable()
export class DevicePictureUploadService {
  constructor(
    private readonly pictures: DevicePictureService,
    private readonly lookup: DeviceLookupService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async upload(device: UploadKey, file: FileUpload | undefined, actor: AuditActor): Promise<void> {
    if (!file) throw new BadRequestException('Send the picture as the field "file".');
    const { description, missing } = await this.lookup.find(device);
    if (missing === 'device_missing') throw new NotFoundException('There is no such device.');
    if (!description) throw new BadGatewayException('The devices of this provider cannot be reached now.');
    // The ID as the provider writes it: the one in the address may be spelled differently.
    const known = { provider: device.provider, deviceId: description.id };
    await this.pictures.upload(known, file);
    await this.record('device.picture_uploaded', known, description.name, actor);
  }

  async remove(device: UploadKey, actor: AuditActor): Promise<void> {
    const { description } = await this.lookup.find(device);
    const known = { provider: device.provider, deviceId: description?.id ?? device.deviceId };
    if (!(await this.pictures.removeUpload(known))) return;
    await this.record('device.picture_removed', known, description?.name ?? known.deviceId, actor);
  }

  private record(
    action: 'device.picture_uploaded' | 'device.picture_removed',
    { provider, deviceId }: UploadKey,
    name: string,
    actor: AuditActor,
  ) {
    return this.audit.record({
      domain: 'administration',
      action,
      actor,
      subject: { type: 'device', id: auditSubjectKeyId(`${provider}/${deviceId}`) },
      details: { provider: auditedLine(provider), deviceId: auditedLine(deviceId), deviceName: auditedLine(name) },
    });
  }
}
