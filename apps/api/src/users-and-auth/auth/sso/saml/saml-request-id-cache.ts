import type { CacheItem, CacheProvider } from '@node-saml/node-saml';
import type { SessionStore } from '../../session-store/session-store';
import { SAML_LOGIN_LIFETIME_MS } from './saml.types';
import { SamlResponseCheck } from './saml-response-check';

/**
 * node-saml's request-ID and assertion-replay cache, kept in the shared {@link SessionStore} (Valkey or the
 * database) so every API instance sees the same pending requests and received assertions. Keys are namespaced per
 * provider.
 *
 * One instance serves one HTTP request. On a callback it is bound to the AuthnRequest ID from this browser's
 * verified sign-in cookie: any other ID reads as absent, so a response answering someone else's request is
 * rejected before that request's entry is touched. Without a bound ID no request ID is found at all. Store errors
 * are tagged, so they are not mistaken for a refused response.
 */
export class SamlRequestIdCache implements CacheProvider {
  constructor(
    private readonly store: SessionStore,
    private readonly providerId: number,
    private readonly boundRequestId?: string,
  ) {}

  private key(key: string): string {
    return `saml-login:${this.providerId}:${key}`;
  }

  private isBound(key: string | null): key is string {
    return key !== null && this.boundRequestId !== undefined && key === this.boundRequestId;
  }

  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    const createdAt = Date.now();
    const saved = await this.store
      .putEphemeralState(this.key(key), value, createdAt + SAML_LOGIN_LIFETIME_MS)
      .catch(SamlResponseCheck.storeFailure);
    return saved ? { value, createdAt } : null;
  }

  async getAsync(key: string): Promise<string | null> {
    return this.isBound(key) ? this.store.getEphemeralState(this.key(key)).catch(SamlResponseCheck.storeFailure) : null;
  }

  async consumeAsync(key: string): Promise<string | null> {
    return this.isBound(key) ? this.store.takeLogoutState(this.key(key)).catch(SamlResponseCheck.storeFailure) : null;
  }

  async removeAsync(key: string | null): Promise<string | null> {
    return this.isBound(key) ? this.store.takeLogoutState(this.key(key)).catch(SamlResponseCheck.storeFailure) : null;
  }

  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    return this.store.putEphemeralState(this.key(key), value, expiresAtMs).catch(SamlResponseCheck.storeFailure);
  }
}
