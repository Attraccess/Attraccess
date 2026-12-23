// Which pictures stand for a device, and fetching the ones providers hand over. A page never waits for a picture: what
// is not stored yet is fetched in the background, one instance at a time, and kept.
import { MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { DevicePictureKind, DeviceProvider } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { limitConcurrency } from '../../common/images/uploaded-image';
import { FileStorageService } from '../../common/services/file-storage.service';
import type { FileUpload } from '../../common/types/file-upload.types';
import { within } from '../model/deadline';
import { DeviceProviderRegistry, type RegisteredProvider } from '../provider-registry.service';
import type { DevicePictureDto, DevicePictureImageDto } from './device-picture.dto';
import {
  DEVICE_PICTURE_STORE,
  type DevicePictureStore,
  type PictureAnswer,
  type PictureEntry,
  type PictureKey,
  type UploadKey,
} from './device-picture-store.port';

/** Whether Attraccess may download product pictures from other sites (Settings, General). */
export const PICTURE_DOWNLOADS = Symbol.for('attraccess.devices.picture-downloads');
export interface PictureDownloads {
  enabled(): Promise<boolean>;
}

/** `picture`: what the provider said, not looked at yet. */
export interface PictureSubject {
  provider: string;
  deviceId?: string;
  picture?: unknown;
}

const SHARED_DIRECTORY = 'device-pictures/shared';
const UPLOAD_DIRECTORY = 'device-pictures/uploads';
export const THUMBNAIL_EDGE = 256;
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;
/** How long a provider may take to hand over one picture. */
export const PICTURE_TIMEOUT_MS = 30_000;
const CLAIM_MS = 2 * PICTURE_TIMEOUT_MS;
/** Logos have slots of their own: those Attraccess ships must not queue behind downloads that hang. */
const PER_PROVIDER_AND_KIND = 2;
const HOUR = 60 * 60 * 1000;
const WEEK = 7 * 24 * HOUR;

const keyText = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' && value.length <= 200 && !value.includes('\0') ? value : null;

/** The keys a provider named; whatever is unusable is left out. */
export function pictureKeys(picture: unknown): { product: string | null; logo: string | null } {
  const { product, logo } = (typeof picture === 'object' && picture !== null ? picture : {}) as Record<string, unknown>;
  return { product: keyText(product), logo: keyText(logo) };
}

/** Only product pictures of MQTT devices come from another site. */
const isDownload = ({ provider, kind }: PictureKey): boolean => provider === MQTT_DEVICE_PROVIDER && kind === 'product';

function isDue(entry: PictureEntry | undefined, version: string, now: Date): boolean {
  if (!entry) return true;
  if (entry.claimedUntil && entry.claimedUntil > now) return false;
  if (entry.version !== version) return true;
  if (entry.status === 'ok') return false;
  return entry.status === 'pending' || !entry.retryAt || entry.retryAt <= now;
}

/** First after an hour, then twice as long each time, up to a week. */
const retryAfter = (failures: number) => Math.min(HOUR * 2 ** (failures - 1), WEEK);

const idOf = ({ provider, kind, key }: PictureKey) => JSON.stringify([provider, kind, key]);
const deviceIdOf = ({ provider, deviceId }: UploadKey) => JSON.stringify([provider, deviceId]);

@Injectable()
export class DevicePictureService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DevicePictureService.name);
  private readonly limits = new Map<string, ReturnType<typeof limitConcurrency>>();
  private readonly fetching = new Map<string, Promise<void>>();

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly files: FileStorageService,
    @Inject(DEVICE_PICTURE_STORE) private readonly store: DevicePictureStore,
    @Inject(PICTURE_DOWNLOADS) private readonly downloads: PictureDownloads,
  ) {}

  onApplicationBootstrap(): void {
    // Not awaited: it must not hold up the start.
    void this.forgetLost().catch((error) => this.logger.warn(`Stored pictures could not be checked: ${error}`));
  }

  /** Forgets the pictures whose file is gone, as after a restore of the database alone, so they are fetched again. */
  async forgetLost(): Promise<void> {
    for (const { filename, ...key } of await this.store.stored()) {
      if (!(await this.files.exists(SHARED_DIRECTORY, filename))) await this.store.forget(key, filename);
    }
  }

  /**
   * The pictures of each subject, in the order given. `fetch`: ask the providers, in the background, for what is
   * missing. Never throws: a device without a picture is better than no device.
   */
  async views(subjects: readonly PictureSubject[], { fetch = true } = {}): Promise<DevicePictureDto[]> {
    const named = subjects.map((subject) => ({ ...subject, ...pictureKeys(subject.picture) }));
    try {
      return await this.resolved(named, fetch);
    } catch (error) {
      this.logger.error('The pictures of devices could not be read', error instanceof Error ? error.stack : error);
      return named.map(({ provider, product, logo }) => ({ provider, product, logo, images: [], pending: false }));
    }
  }

  async view(subject: PictureSubject, options?: { fetch?: boolean }): Promise<DevicePictureDto> {
    const [view] = await this.views([subject], options);
    return view;
  }

  /** Stores an uploaded picture for one device; an earlier one is replaced. */
  async upload(device: UploadKey, file: FileUpload): Promise<void> {
    const filename = await this.files.saveUploadedThumbnail(file, UPLOAD_DIRECTORY, THUMBNAIL_EDGE);
    const replaced = await this.store.saveUpload({ ...device, filename }).catch(async (error) => {
      await this.discard(UPLOAD_DIRECTORY, filename);
      throw error;
    });
    if (replaced) await this.discard(UPLOAD_DIRECTORY, replaced);
  }

  /** Whether there was an upload. */
  async removeUpload(device: UploadKey): Promise<boolean> {
    const filename = await this.store.removeUpload(device);
    if (filename) await this.discard(UPLOAD_DIRECTORY, filename);
    return filename !== null;
  }

  /** Resolves when nothing is being fetched any more. For tests. */
  async settled(): Promise<void> {
    while (this.fetching.size > 0) await Promise.all(this.fetching.values());
  }

  private async resolved(
    subjects: (PictureSubject & { product: string | null; logo: string | null })[],
    fetch: boolean,
  ): Promise<DevicePictureDto[]> {
    const keysOf = ({ provider, product, logo }: (typeof subjects)[number]): PictureKey[] => [
      ...(product ? [{ provider, kind: 'product' as const, key: product }] : []),
      ...(logo ? [{ provider, kind: 'logo' as const, key: logo }] : []),
    ];
    const keys = new Map(subjects.flatMap(keysOf).map((key) => [idOf(key), key]));
    const devices = subjects.flatMap(({ provider, deviceId }) => (deviceId ? [{ provider, deviceId }] : []));
    const [entries, uploads] = await Promise.all([this.store.entries([...keys.values()]), this.store.uploads(devices)]);
    const entryOf = new Map(entries.map((entry) => [idOf(entry), entry]));
    const uploadOf = new Map(uploads.map((upload) => [deviceIdOf(upload), upload.filename]));
    const now = new Date();
    const waiting = new Set<string>();
    const needsSetting = [...keys.values()].some((key) => isDownload(key) && !entryOf.get(idOf(key))?.filename);
    const mayDownload = needsSetting && (await this.downloads.enabled());
    for (const [id, key] of keys) {
      const registered = this.registry.get(key.provider);
      if (!registered?.provider.picture || (isDownload(key) && !mayDownload)) continue;
      const entry = entryOf.get(id);
      const due = isDue(entry, registered.version, now);
      if (!entry?.filename && (due || entry?.status === 'pending')) waiting.add(id);
      if (fetch && due) this.request(key, registered);
    }
    return subjects.map((subject) => {
      const images: DevicePictureImageDto[] = [];
      const upload = subject.deviceId && uploadOf.get(deviceIdOf(subject as UploadKey));
      if (upload) images.push({ source: 'upload', url: this.files.getPublicPath(UPLOAD_DIRECTORY, upload) });
      let pending = false;
      for (const key of keysOf(subject)) {
        const filename = entryOf.get(idOf(key))?.filename;
        if (filename) images.push({ source: key.kind, url: this.files.getPublicPath(SHARED_DIRECTORY, filename) });
        pending ||= waiting.has(idOf(key));
      }
      const { provider, product, logo } = subject;
      return { provider, product, logo, images, pending: pending && !upload };
    });
  }

  private request(key: PictureKey, registered: RegisteredProvider): void {
    const id = idOf(key);
    if (this.fetching.has(id)) return;
    // Each provider has slots of its own: one that hangs holds up only itself.
    const slots = JSON.stringify([key.provider, key.kind]);
    const limit = this.limits.get(slots) ?? limitConcurrency(PER_PROVIDER_AND_KIND);
    this.limits.set(slots, limit);
    const work = limit(() => this.fetch(key, registered))
      .catch((error) => this.logger.warn(`The ${key.kind} picture of "${key.provider}" could not be stored: ${error}`))
      .finally(() => this.fetching.delete(id));
    this.fetching.set(id, work);
  }

  private async fetch(key: PictureKey, { provider, version }: RegisteredProvider): Promise<void> {
    const now = new Date();
    const held = await this.store.claim(key, now, new Date(now.getTime() + CLAIM_MS));
    if (!held) return;
    // Another instance may have answered since this one looked; the switch may have been turned since.
    if (!isDue({ ...held, claimedUntil: null }, version, now)) return this.store.release(key);
    if (isDownload(key) && !(await this.downloads.enabled())) return this.store.release(key);
    let answer: PictureAnswer;
    try {
      const bytes = await this.ask(provider, key.kind, key.key);
      const filename = bytes === null ? null : await this.files.saveThumbnail(bytes, SHARED_DIRECTORY, THUMBNAIL_EDGE);
      const retryAt = filename ? null : new Date(Date.now() + WEEK);
      answer = { status: filename ? 'ok' : 'none', filename, version, failures: 0, retryAt };
    } catch (error) {
      this.logger.warn(
        `No ${key.kind} picture from "${key.provider}" now: ${error instanceof Error ? error.message : error}`,
      );
      // An older picture stays until there is a new answer.
      const failures = held.version === version ? held.failures + 1 : 1;
      const retryAt = new Date(Date.now() + retryAfter(failures));
      answer = { status: 'error', filename: held.filename, version, failures, retryAt };
    }
    await this.store.answer(key, answer).catch(async (error) => {
      if (answer.filename && answer.filename !== held.filename) await this.discard(SHARED_DIRECTORY, answer.filename);
      throw error;
    });
    if (held.filename && held.filename !== answer.filename) await this.discard(SHARED_DIRECTORY, held.filename);
  }

  private async ask(provider: DeviceProvider, kind: DevicePictureKind, key: string): Promise<Buffer | null> {
    const stop = new AbortController();
    try {
      const answered = await within(
        PICTURE_TIMEOUT_MS,
        Promise.resolve(provider.picture?.({ kind, key, signal: stop.signal })).then((value) => ({ value })),
      );
      if (!answered) throw new Error('It did not answer in time.');
      const { value } = answered;
      if (value === null || value === undefined) return null;
      if (!(value instanceof Uint8Array) || value.byteLength > PICTURE_MAX_BYTES) {
        throw new Error('The answer is not a picture of at most 5 MB.');
      }
      return Buffer.from(value);
    } finally {
      stop.abort();
    }
  }

  private async discard(directory: string, filename: string): Promise<void> {
    await this.files
      .deleteFile(directory, filename)
      .catch((error) => this.logger.warn(`The picture ${filename} was not deleted: ${error}`));
  }
}
