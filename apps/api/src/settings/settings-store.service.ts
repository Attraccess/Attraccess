import { Inject, Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../encryption/encryption.service';
import { APP_PARENT, SETTINGS_CACHE_TTL_MS } from './constants';
import { SETTINGS_ROWS, SettingsLock, SettingsReadContext, SettingsRows } from './settings-rows.port';

type CachedSetting = {
  value: string | null;
  configured: boolean;
  expiresAt: number;
};

@Injectable()
export class SettingsStoreService {
  private readonly logger = new Logger(SettingsStoreService.name);
  private readonly cache = new Map<string, CachedSetting>();

  constructor(
    @Inject(SETTINGS_ROWS)
    private readonly rows: SettingsRows,
    private readonly encryptionService: EncryptionService,
  ) {}

  async get(key: string): Promise<string | null> {
    return this.getPlainSetting(APP_PARENT, key);
  }

  /**
   * With a transaction, a cache miss reads through it (no wait on another connection) and is not cached,
   * because the transaction may still roll back.
   */
  async getPlainSetting(parent: string, key: string, transaction?: SettingsReadContext): Promise<string | null> {
    const cacheKey = this.getCacheKey(parent, key);
    const cached = this.getCached(cacheKey);
    if (cached) {
      return cached.value;
    }

    if (transaction) {
      return this.rows.findValue(parent, key, transaction);
    }

    const existing = await this.rows.findValue(parent, key);
    if (existing !== null) {
      this.setCache(cacheKey, existing, true);
      return existing;
    }
    this.setCache(cacheKey, null, false);
    return null;
  }

  async getSecretSetting(parent: string, key: string): Promise<{ value: string | null; configured: boolean }> {
    const cacheKey = this.getCacheKey(parent, key);
    const cached = this.getCached(cacheKey);
    if (cached) {
      return { value: cached.value, configured: cached.configured };
    }

    const existing = await this.rows.findValue(parent, key);
    if (existing) {
      const decrypted = this.decryptSecret(parent, key, existing);
      this.setCache(cacheKey, decrypted, true);
      return { value: decrypted, configured: true };
    }
    this.setCache(cacheKey, null, false);
    return { value: null, configured: false };
  }

  async setPlainSetting(parent: string, key: string, value: string | null): Promise<void> {
    const cacheKey = this.getCacheKey(parent, key);
    const normalized = this.normalizeString(value);
    if (!normalized) {
      await this.rows.remove(parent, key);
      this.setCache(cacheKey, null, false);
      return;
    }

    await this.upsertSetting(parent, key, normalized);
    this.setCache(cacheKey, normalized, true);
  }

  async setSecretSetting(parent: string, key: string, value: string | null): Promise<void> {
    const cacheKey = this.getCacheKey(parent, key);
    const normalized = this.normalizeString(value);
    if (!normalized) {
      await this.rows.remove(parent, key);
      this.setCache(cacheKey, null, false);
      return;
    }

    const encrypted = this.encryptionService.encrypt(normalized);
    await this.upsertSetting(parent, key, encrypted);
    this.setCache(cacheKey, normalized, true);
  }

  /**
   * Reads and writes secret settings in one transaction under the advisory lock `lock`, past this node's cache, so the
   * same change on another API node cannot interleave. The cache of every key written is dropped after the commit;
   * when `work` throws, nothing is written.
   */
  async withLockedSecrets<T>(lock: SettingsLock, work: (secrets: LockedSecrets) => Promise<T>): Promise<T> {
    if (!this.rows.withLock) throw new Error('These settings rows cannot take a lock');
    const written = new Set<string>();
    try {
      return await this.rows.withLock(lock, (rows) =>
        work({
          read: async (parent, key) => {
            const stored = await rows.findValue(parent, key);
            return stored ? this.decryptSecret(parent, key, stored) : null;
          },
          write: async (parent, key, value) => {
            written.add(this.getCacheKey(parent, key));
            const normalized = this.normalizeString(value);
            if (normalized) await rows.upsertValue(parent, key, this.encryptionService.encrypt(normalized));
            else await rows.remove(parent, key);
          },
        }),
      );
    } finally {
      for (const cacheKey of written) this.cache.delete(cacheKey);
    }
  }

  /**
   * {@link withLockedSecrets} for one plain setting: `change` gets the value as stored now and returns the new one
   * (null removes it). The cache of the setting is dropped after the commit.
   */
  async changeLockedPlainSetting(
    lock: SettingsLock,
    parent: string,
    key: string,
    change: (value: string | null) => string | null,
  ): Promise<void> {
    if (!this.rows.withLock) throw new Error('These settings rows cannot take a lock');
    try {
      await this.rows.withLock(lock, async (rows) => {
        const next = this.normalizeString(change(await rows.findValue(parent, key)));
        if (next) await rows.upsertValue(parent, key, next);
        else await rows.remove(parent, key);
      });
    } finally {
      this.forget(parent, key);
    }
  }

  /** Drops the cached value, so the next read sees what another API node stored. */
  forget(parent: string, key: string): void {
    this.cache.delete(this.getCacheKey(parent, key));
  }

  private getCacheKey(parent: string, key: string): string {
    return `${parent}:${key}`;
  }

  private getCached(cacheKey: string): CachedSetting | null {
    const cached = this.cache.get(cacheKey);
    if (!cached) {
      return null;
    }
    if (Date.now() > cached.expiresAt) {
      this.cache.delete(cacheKey);
      return null;
    }
    return cached;
  }

  private setCache(cacheKey: string, value: string | null, configured: boolean): void {
    this.cache.set(cacheKey, {
      value,
      configured,
      expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
    });
  }

  private normalizeString(value: string | null | undefined): string | null {
    if (typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private async upsertSetting(parent: string, key: string, value: string): Promise<void> {
    await this.rows.upsertValue(parent, key, value);
  }

  private decryptSecret(parent: string, key: string, value: string): string {
    try {
      return this.encryptionService.decrypt(value);
    } catch (error) {
      this.logger.warn(`Failed to decrypt setting ${parent}:${key}, falling back to raw value`, error as Error);
      return value;
    }
  }
}

/** Secret settings inside {@link SettingsStoreService.withLockedSecrets}: decrypted reads, encrypted writes. */
export interface LockedSecrets {
  read(parent: string, key: string): Promise<string | null>;
  /** Null or an empty value removes the setting. */
  write(parent: string, key: string, value: string | null): Promise<void>;
}
