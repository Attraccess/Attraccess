import type { DevicePictureKind } from '@attraccess/plugins-backend-sdk';

export interface PictureKey {
  provider: string;
  kind: DevicePictureKind;
  key: string;
}

export interface PictureEntry extends PictureKey {
  status: 'pending' | 'ok' | 'none' | 'error';
  filename: string | null;
  version: string;
  failures: number;
  retryAt: Date | null;
  claimedUntil: Date | null;
}

export interface UploadKey {
  provider: string;
  deviceId: string;
}

export interface PictureUpload extends UploadKey {
  filename: string;
}

/** How asking went; it ends the claim. */
export type PictureAnswer = Pick<PictureEntry, 'status' | 'filename' | 'version' | 'failures' | 'retryAt'>;

export interface DevicePictureStore {
  /** The entries of exactly these keys, as far as there are any. */
  entries(keys: readonly PictureKey[]): Promise<PictureEntry[]>;
  /**
   * Reserves a key for one instance until `until`, creating its entry. Null when another instance holds it. Atomic
   * across API instances.
   */
  claim(key: PictureKey, now: Date, until: Date): Promise<PictureEntry | null>;
  release(key: PictureKey): Promise<void>;
  answer(key: PictureKey, answer: PictureAnswer): Promise<void>;
  /** Every picture there is a file of. */
  stored(): Promise<(PictureKey & { filename: string })[]>;
  /** Drops the entry, unless it has another file by now. */
  forget(key: PictureKey, filename: string): Promise<void>;
  uploads(keys: readonly UploadKey[]): Promise<PictureUpload[]>;
  uploadsOf(provider: string): Promise<PictureUpload[]>;
  /** Returns the file that was replaced, if any. */
  saveUpload(upload: PictureUpload): Promise<string | null>;
  /** Returns the file of the removed upload, or null when there was none. */
  removeUpload(key: UploadKey): Promise<string | null>;
}

export const DEVICE_PICTURE_STORE = Symbol.for('attraccess.devices.picture-store');
