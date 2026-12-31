import {
  type AuditEntry,
  type AuditPhotoReason,
  type AuditPhotoRecord,
  type AuditPhotoState,
  type PinPhotoCamera,
} from '@attraccess/application-models';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { SettingsStoreService } from '../../settings/settings-store.service';
import { readAuditSettings } from '../audit.config';
import { AuditService } from '../audit.service';
import { auditCutoff } from '../persistence/audit-storage';
import { AuditPhotoFileStorage } from './audit-photo-file-storage';
import { AUDIT_PHOTO_STORE, type AuditPhotoStore } from './audit-photo-store.port';

/** An iPad keeps a photo for seven days; one that did not come a day later never will. */
const WAITING_MS = 8 * 86_400_000;

export interface AuditPhotoView {
  camera: PinPhotoCamera;
  state: AuditPhotoState;
  reason: AuditPhotoReason | null;
}

/** What people who may read the audit log see of the photos. */
@Injectable()
export class AuditPhotosService {
  constructor(
    @Inject(AUDIT_PHOTO_STORE) private readonly store: AuditPhotoStore,
    private readonly files: AuditPhotoFileStorage,
    private readonly audit: AuditService,
    private readonly settings: SettingsStoreService,
  ) {}

  /** The entries, each with its photos when it has any. */
  async withPhotos<T extends Pick<AuditEntry, 'action' | 'outcome' | 'operationId'>>(
    entries: T[],
  ): Promise<(T & { photos?: AuditPhotoView[] })[]> {
    const wrongPins = entries.filter(({ action, outcome }) => action === 'device.pin_entered' && outcome === 'failed');
    const photos = await this.store.findByOperations(wrongPins.map(({ operationId }) => operationId));
    if (!photos.length) return entries;
    const views = new Map<string, AuditPhotoView[]>();
    for (const photo of photos)
      views.set(photo.operationId, [...(views.get(photo.operationId) ?? []), await this.view(photo)]);
    return entries.map((entry) => {
      const own = wrongPins.includes(entry) ? views.get(entry.operationId) : undefined;
      return own ? { ...entry, photos: own } : entry;
    });
  }

  private async view({ camera, state, reason, filename, recordedAt }: AuditPhotoRecord): Promise<AuditPhotoView> {
    if (state === 'waiting' && recordedAt.getTime() < Date.now() - WAITING_MS)
      return { camera, state: 'missing', reason: 'never_arrived' };
    if (state === 'stored' && !(filename && (await this.files.exists(filename))))
      return { camera, state: 'missing', reason: 'file_missing' };
    return { camera, state, reason };
  }

  /** 404 for everything that is not there, also once the entry is older than entries are kept. */
  async read(operationId: string, camera: PinPhotoCamera): Promise<Buffer> {
    const { retention_days } = await readAuditSettings(this.settings);
    const { entries } = await this.audit.read((reader) =>
      reader.findEntries({ notBefore: auditCutoff(retention_days), operationId }, 1),
    );
    const photos = entries.length ? await this.store.findByOperations([operationId]) : [];
    const filename = photos.find((photo) => photo.camera === camera && photo.state === 'stored')?.filename;
    if (!filename) throw new NotFoundException('Photo not found');
    return this.files.read(filename);
  }
}
