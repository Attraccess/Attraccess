import { AuditPhoto } from '@attraccess/database-entities';
import type { AuditPhotoReason, AuditPhotoRecord } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import type { AuditPhotoKey, AuditPhotoStore, NewAuditPhoto } from '../../../audit/photos/audit-photo-store.port';
import type { TransactionScope } from '../../unit-of-work';
import { TransactionContextResolver } from '../transaction-context';

const toRecord = (row: AuditPhoto): AuditPhotoRecord => ({
  operationId: row.operationId,
  camera: row.camera,
  deviceId: row.deviceId,
  state: row.state,
  reason: row.reason,
  filename: row.filename,
  size: row.size,
  uploadUntil: row.uploadUntil,
  recordedAt: row.recordedAt,
});

@Injectable()
export class TypeOrmAuditPhotoStore implements AuditPhotoStore {
  constructor(private readonly transactions: TransactionContextResolver) {}

  private photos(scope?: TransactionScope) {
    return this.transactions.manager(scope).getRepository(AuditPhoto);
  }

  async add(photos: NewAuditPhoto[], scope: TransactionScope): Promise<void> {
    if (!photos.length) return;
    const recordedAt = new Date();
    await this.photos(scope).insert(
      photos.map((photo) => ({
        ...photo,
        state: photo.reason ? ('missing' as const) : ('waiting' as const),
        recordedAt,
      })),
    );
  }

  async countEntriesWithPhotos(deviceId: number, since: Date, scope: TransactionScope) {
    const [counts]: [{ ofDevice: number; total: number }] = await this.transactions.manager(scope).query(
      `SELECT COUNT(DISTINCT "operationId") FILTER (WHERE "deviceId" = $1)::int AS "ofDevice",
              COUNT(DISTINCT "operationId")::int AS "total"
         FROM "audit_photo" WHERE "recordedAt" > $2 AND "state" <> 'missing'`,
      [deviceId, since],
    );
    return counts;
  }

  async findByOperations(operationIds: string[]): Promise<AuditPhotoRecord[]> {
    if (!operationIds.length) return [];
    const rows = await this.photos().find({
      where: { operationId: In(operationIds) },
      order: { operationId: 'ASC', camera: 'DESC' },
    });
    return rows.map(toRecord);
  }

  async findByUploadToken(uploadTokenHash: string): Promise<AuditPhotoRecord | null> {
    const row = await this.photos().findOneBy({ uploadTokenHash });
    return row && toRecord(row);
  }

  async allowUpload({ operationId, camera, deviceId }: AuditPhotoKey, tokenHash: string, until: Date) {
    const { affected } = await this.photos().update(
      { operationId, camera, deviceId, state: 'waiting' },
      { uploadTokenHash: tokenHash, uploadUntil: until },
    );
    return affected === 1;
  }

  async store(uploadTokenHash: string, file: { filename: string; size: number }): Promise<boolean> {
    const { affected } = await this.photos().update(
      { uploadTokenHash, state: 'waiting' },
      { ...file, state: 'stored' },
    );
    return affected === 1;
  }

  async giveUp({ operationId, camera, deviceId }: AuditPhotoKey, reason: AuditPhotoReason): Promise<void> {
    await this.photos().update({ operationId, camera, deviceId, state: 'waiting' }, { state: 'missing', reason });
  }

  async deleteWithoutEntry(limit: number): Promise<{ deleted: number; filenames: string[] }> {
    // Entry and photo are written in one transaction, so a photo without entry is one whose entry was deleted.
    const [rows]: [{ filename: string | null }[], number] = await this.transactions.manager().query(
      `DELETE FROM "audit_photo" WHERE ("operationId", "camera") IN (
         SELECT photo."operationId", photo."camera" FROM "audit_photo" photo
          WHERE NOT EXISTS (SELECT 1 FROM "audit_log" entry WHERE entry."operationId" = photo."operationId")
          LIMIT $1
       ) RETURNING "filename"`,
      [limit],
    );
    return { deleted: rows.length, filenames: rows.flatMap(({ filename }) => filename ?? []) };
  }

  async knownFilenames(filenames: string[]): Promise<Set<string>> {
    if (!filenames.length) return new Set();
    const rows = await this.photos().find({ where: { filename: In(filenames) }, select: { filename: true } });
    return new Set(rows.flatMap(({ filename }) => filename ?? []));
  }
}
