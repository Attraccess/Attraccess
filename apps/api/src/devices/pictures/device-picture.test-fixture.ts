// The picture service of a test: an in-memory store and real files in a temporary directory.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { FileStorageService } from '../../common/services/file-storage.service';
import type { DeviceProviderRegistry } from '../provider-registry.service';
import type {
  DevicePictureStore,
  PictureAnswer,
  PictureEntry,
  PictureKey,
  PictureUpload,
  UploadKey,
} from './device-picture-store.port';
import { DevicePictureService } from './device-picture.service';

const idOf = ({ provider, kind, key }: PictureKey) => JSON.stringify([provider, kind, key]);
const deviceIdOf = ({ provider, deviceId }: UploadKey) => JSON.stringify([provider, deviceId]);

export class FakeDevicePictureStore implements DevicePictureStore {
  readonly rows = new Map<string, PictureEntry>();
  readonly uploaded = new Map<string, PictureUpload>();

  async entries(keys: readonly PictureKey[]): Promise<PictureEntry[]> {
    return keys.flatMap((key) => {
      const row = this.rows.get(idOf(key));
      return row ? [{ ...row }] : [];
    });
  }

  async claim({ provider, kind, key }: PictureKey, now: Date, until: Date): Promise<PictureEntry | null> {
    const id = idOf({ provider, kind, key });
    const row = this.rows.get(id);
    if (row?.claimedUntil && row.claimedUntil >= now) return null;
    const claimed: PictureEntry = {
      ...(row ?? { provider, kind, key, status: 'pending', filename: null, version: '', failures: 0, retryAt: null }),
      claimedUntil: until,
    };
    this.rows.set(id, claimed);
    return { ...claimed };
  }

  async release(key: PictureKey): Promise<void> {
    const row = this.rows.get(idOf(key));
    if (row) row.claimedUntil = null;
  }

  async answer(key: PictureKey, answer: PictureAnswer): Promise<void> {
    const row = this.rows.get(idOf(key));
    if (row) Object.assign(row, answer, { claimedUntil: null });
  }

  async stored(): Promise<(PictureKey & { filename: string })[]> {
    return [...this.rows.values()].flatMap(({ provider, kind, key, filename }) =>
      filename ? [{ provider, kind, key, filename }] : [],
    );
  }

  async forget(key: PictureKey, filename: string): Promise<void> {
    if (this.rows.get(idOf(key))?.filename === filename) this.rows.delete(idOf(key));
  }

  async uploadsOf(provider: string): Promise<PictureUpload[]> {
    return [...this.uploaded.values()].filter((upload) => upload.provider === provider);
  }

  async uploads(keys: readonly UploadKey[]): Promise<PictureUpload[]> {
    return keys.flatMap((key) => this.uploaded.get(deviceIdOf(key)) ?? []);
  }

  async saveUpload(upload: PictureUpload): Promise<string | null> {
    const before = this.uploaded.get(deviceIdOf(upload))?.filename ?? null;
    this.uploaded.set(deviceIdOf(upload), upload);
    return before;
  }

  async removeUpload(key: UploadKey): Promise<string | null> {
    const before = this.uploaded.get(deviceIdOf(key))?.filename ?? null;
    this.uploaded.delete(deviceIdOf(key));
    return before;
  }
}

const roots: string[] = [];
afterAll(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

export function testPictures(registry: DeviceProviderRegistry) {
  const root = mkdtempSync(join(tmpdir(), 'device-pictures-'));
  roots.push(root);
  const storage = {
    cdn: { root, serveRoot: '/cdn' },
    maxFileSize: 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  };
  const files = new FileStorageService({ get: () => storage } as unknown as ConfigService);
  const store = new FakeDevicePictureStore();
  const downloads = { allowed: true, enabled: async () => downloads.allowed };
  const service = new DevicePictureService(registry, files, store, downloads);
  return { root, store, files, downloads, service };
}
