import { DevicePicture, DevicePictureUpload } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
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

  async stored(): Promise<(PictureKey & { filename: string })[]> {
    const rows = await this.pictures.find({
      select: { provider: true, kind: true, key: true, filename: true },
      where: { filename: Not(IsNull()) },
    });
    return rows.map(({ provider, kind, key, filename }) => ({ provider, kind, key, filename: filename as string }));
  }

  async forget({ provider, kind, key }: PictureKey, filename: string): Promise<void> {
    await this.pictures.delete({ provider, kind, key, filename });
  }

  async uploadsOf(provider: string): Promise<PictureUpload[]> {
    return this.uploaded.find({ where: { provider } });
  }

  async uploads(keys: readonly UploadKey[]): Promise<PictureUpload[]> {
    if (keys.length === 0) return [];
    return this.uploaded.find({ where: keys.map(({ provider, deviceId }) => ({ provider, deviceId })) });
  }

  async saveUpload({ provider, deviceId, filename }: PictureUpload): Promise<string | null> {
    return this.uploaded.manager.transaction(async (manager) => {
      const uploads = manager.getRepository(DevicePictureUpload);
      // Two first uploads at the same time: the later one waits here for the other and then replaces it.
      const added = await uploads
        .createQueryBuilder()
        .insert()
        .values({ provider, deviceId, filename })
        .orIgnore()
        .returning('filename')
        .execute();
      if ((added.raw as unknown[]).length > 0) return null;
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
