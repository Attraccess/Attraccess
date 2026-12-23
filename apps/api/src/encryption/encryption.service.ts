import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  decryptToken,
  encryptToken,
  type Keyring,
  mainKeyring,
  TOKEN_VERSION,
} from '../../scripts/lib/main-secret.mjs';
import { mainSecretOf } from '../main-secret/main-secret';

export { TOKEN_VERSION };
/** How many legacy plugin keys a plugin decryption tries after the current one. */
export const MAX_LEGACY_PLUGIN_KEYS = 8;

/** Encrypts stored credentials with keys derived from the main secret (scripts/lib/main-secret.mjs). */
@Injectable()
export class EncryptionService {
  private keyring: Keyring | null = null;

  constructor(private readonly configService: ConfigService) {}

  private keys(): Keyring {
    this.keyring ??= mainKeyring(mainSecretOf(this.configService));
    return this.keyring;
  }

  isEncrypted(value: string | null | undefined): value is string {
    return typeof value === 'string' && value.startsWith(`${TOKEN_VERSION}.`);
  }

  encryptIfPlain(value: string | null | undefined): string | null {
    if (value === null || value === undefined) {
      return null;
    }
    if (this.isEncrypted(value)) {
      return value;
    }
    return this.encrypt(value);
  }

  decryptIfEncrypted(value: string | null | undefined): string | null {
    if (value === null || value === undefined) {
      return null;
    }
    if (!this.isEncrypted(value)) {
      return value;
    }
    return this.decrypt(value);
  }

  encrypt(plaintext: string): string {
    if (typeof plaintext !== 'string') {
      throw new TypeError('encrypt: plaintext must be a string');
    }
    return encryptToken(this.keys().content, plaintext);
  }

  decrypt(token: string): string {
    if (typeof token !== 'string' || token.length === 0) {
      throw new TypeError('decrypt: token must be a non-empty string');
    }

    return decryptToken(this.keys().content, token);
  }

  encryptForPlugin(pluginId: string, plaintext: string): string {
    if (!pluginId || !/^[A-Za-z0-9_-]+$/.test(pluginId)) throw new Error('plugin ID is required for encryption');
    if (typeof plaintext !== 'string') throw new TypeError('encrypt: plaintext must be a string');
    return encryptToken(this.keys().plugin(pluginId), plaintext);
  }

  /**
   * Decrypts with the key of `pluginId`, then (for values encrypted before the plugin id followed the plugin name)
   * with the keys of its `legacyIds`, in order. AES-GCM authenticates: a wrong key fails, it never yields wrong
   * plaintext. At most {@link MAX_LEGACY_PLUGIN_KEYS} legacy keys are tried; when none fits, the error of the current
   * key is thrown. A function for `legacyIds` is only called when the current key fails.
   */
  decryptForPlugin(
    pluginId: string,
    token: string,
    legacyIds: readonly string[] | (() => readonly string[]) = [],
  ): string {
    if (!pluginId || !/^[A-Za-z0-9_-]+$/.test(pluginId)) throw new Error('plugin ID is required for decryption');
    if (typeof token !== 'string' || token.length === 0)
      throw new TypeError('decrypt: token must be a non-empty string');
    try {
      return decryptToken(this.keys().plugin(pluginId), token);
    } catch (error) {
      const candidates = (typeof legacyIds === 'function' ? legacyIds() : legacyIds)
        .filter((id) => id !== pluginId && /^[A-Za-z0-9_-]+$/.test(id))
        .slice(0, MAX_LEGACY_PLUGIN_KEYS);
      for (const legacyId of candidates) {
        try {
          return decryptToken(this.keys().plugin(legacyId), token);
        } catch {
          // Not this key: try the next one.
        }
      }
      throw error;
    }
  }
}
