import type { AuditPhotoReason, AuditPhotoRecord, PinPhotoCamera } from '@attraccess/application-models';
import type { TransactionScope } from '../../database/unit-of-work';

export const AUDIT_PHOTO_STORE = Symbol.for('attraccess.audit.photo-store');

export interface NewAuditPhoto {
  operationId: string;
  camera: PinPhotoCamera;
  deviceId: number;
  /** Known already: there will be no photo. */
  reason: AuditPhotoReason | null;
}

/** Which photo of which device. */
export type AuditPhotoKey = Pick<AuditPhotoRecord, 'operationId' | 'camera' | 'deviceId'>;

/** The photos of audit entries. Every change is one conditional statement, so several API nodes can do it at once. */
export interface AuditPhotoStore {
  add(photos: NewAuditPhoto[], scope: TransactionScope): Promise<void>;
  /** How many entries since then have or wait for photos: those of the device, and of all devices. */
  countEntriesWithPhotos(
    deviceId: number,
    since: Date,
    scope: TransactionScope,
  ): Promise<{ ofDevice: number; total: number }>;
  findByOperations(operationIds: string[]): Promise<AuditPhotoRecord[]>;
  findByUploadToken(tokenHash: string): Promise<AuditPhotoRecord | null>;
  /** Replaces an earlier token; false when no such photo is waited for. */
  allowUpload(photo: AuditPhotoKey, tokenHash: string, until: Date): Promise<boolean>;
  /** False when the photo was not waited for any more. */
  store(tokenHash: string, file: { filename: string; size: number }): Promise<boolean>;
  /** No photo will come. Changes nothing unless it is still waited for. */
  giveUp(photo: AuditPhotoKey, reason: AuditPhotoReason): Promise<void>;
  /** Deletes up to `limit` photos whose audit entry is gone and returns their number and files. */
  deleteWithoutEntry(limit: number): Promise<{ deleted: number; filenames: string[] }>;
  /** Those of `filenames` that belong to a photo. */
  knownFilenames(filenames: string[]): Promise<Set<string>>;
}
