import { DevicePicture, DevicePictureUpload } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type {
  DevicePictureStore,
  PictureAnswer,
  PictureEntry,
  PictureKey,
  PictureUpload,
  UploadKey,
} from '../../../devices/pictures/device-picture-store.port';

@Injectable()
export class TypeOrmDevicePictureStore implements DevicePictureStore {
  constructor(
    @InjectRepository(DevicePicture) private readonly pictures: Repository<DevicePicture>,
    @InjectRepository(DevicePictureUpload) private readonly uploaded: Repository<DevicePictureUpload>,
  ) {}

  async entries(keys: readonly PictureKey[]): Promise<PictureEntry[]> {
    if (keys.length === 0) return [];
    return this.pictures.find({ where: keys.map(({ provider, kind, key }) => ({ provider, kind, key })) });
  }

  async claim({ provider, kind, key }: PictureKey, now: Date, until: Date): Promise<PictureEntry | null> {
    const rows: PictureEntry[] = await this.pictures.query(
      `INSERT INTO "device_picture" AS "held" ("provider", "kind", "key", "claimedUntil") VALUES ($1, $2, $3, $4)
       ON CONFLICT ("provider", "kind", "key") DO UPDATE SET "claimedUntil" = EXCLUDED."claimedUntil"
       WHERE "held"."claimedUntil" IS NULL OR "held"."claimedUntil" < $5
       RETURNING *`,
      [provider, kind, key, until, now],
    );
    return rows[0] ?? null;
  }

  async release({ provider, kind, key }: PictureKey): Promise<void> {
    await this.pictures.update({ provider, kind, key }, { claimedUntil: null });
  }

  async answer({ provider, kind, key }: PictureKey, answer: PictureAnswer): Promise<void> {
    await this.pictures.update({ provider, kind, key }, { ...answer, claimedUntil: null });
  }

  async uploads(keys: readonly UploadKey[]): Promise<PictureUpload[]> {
    if (keys.length === 0) return [];
    return this.uploaded.find({ where: keys.map(({ provider, deviceId }) => ({ provider, deviceId })) });
  }

  async saveUpload({ provider, deviceId, filename }: PictureUpload): Promise<string | null> {
    return this.uploaded.manager.transaction(async (manager) => {
      const uploads = manager.getRepository(DevicePictureUpload);
      const before = await uploads.findOne({ where: { provider, deviceId }, lock: { mode: 'pessimistic_write' } });
      await uploads.save({ provider, deviceId, filename });
      return before?.filename ?? null;
    });
  }

  async removeUpload({ provider, deviceId }: UploadKey): Promise<string | null> {
    const removed = await this.uploaded
      .createQueryBuilder()
      .delete()
      .where({ provider, deviceId })
      .returning('filename')
      .execute();
    return (removed.raw as { filename: string }[])[0]?.filename ?? null;
  }
}
