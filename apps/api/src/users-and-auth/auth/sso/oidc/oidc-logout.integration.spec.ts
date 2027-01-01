import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, JWTPayload } from 'jose';
import { ModuleRef } from '@nestjs/core';
import { SSOProviderOIDCConfiguration } from '@attraccess/database-entities';
import { SSOProviderType, SsoSessionContext } from '@attraccess/application-models';
import { OidcTokenVerifier } from './oidc-token-verifier.service';
import { SsoLogoutService } from '../sso-logout.service';
import { licenseStub } from '../../../../license/license-stub.test-fixture';
import { SessionService } from '../../session.service';
import { SSOService } from '../sso.service';
import { SessionStore } from '../../session-store/session-store';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../../../../settings/server-settings';
import { SettingsService } from '../../../../settings/settings.service';
import { EncryptionService } from '../../../../encryption/encryption.service';

jest.setTimeout(30000);
const event = { 'http://schemas.openid.net/event/backchannel-logout': {} };

describe('Signed OIDC logout with a local discovery/JWKS provider', () => {
  let server: Server;
  let issuer: string;
  let config: SSOProviderOIDCConfiguration;
  let key: Awaited<ReturnType<typeof generateKeyPair>>;
  let verifier: OidcTokenVerifier;
  let service: SsoLogoutService;
  const license = licenseStub();
  let jwks: { keys: unknown[] };
  let discoveryOverride: Record<string, unknown> | undefined;
  const receipts = new Map<string, { value: string; expiry: number }>();
  const sessions = { revokeSsoSessions: jest.fn(), getLogoutSession: jest.fn(), revokeLogoutSession: jest.fn() };
  const store = {
    putLogoutState: async (id: string, value: string, expiry: number) => {
      if ((receipts.get(id)?.expiry ?? 0) > Date.now()) return false;
      receipts.set(id, { value, expiry });
      return true;
    },
    takeLogoutState: async (id: string) => {
      const entry = receipts.get(id);
      receipts.delete(id);
      return entry && entry.expiry > Date.now() ? entry.value : null;
    },
  };
  Object.assign(sessions, {
    revokeSsoSessionsOnce: async (
      selector: unknown,
      receipt: { key: string; expiresAt: number; requireMatch?: boolean },
    ) => {
      if (!(await store.putLogoutState(receipt.key, 'seen', receipt.expiresAt))) return false;
      const count = await sessions.revokeSsoSessions(selector);
      if (receipt.requireMatch && count === 0) {
        receipts.delete(receipt.key);
        return false;
      }
      return true;
    },
  });
  beforeAll(async () => {
    key = await generateKeyPair('RS256');
    jwks = { keys: [{ ...(await exportJWK(key.publicKey)), kid: 'first', alg: 'RS256' }] };
    server = createServer((request, response) => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/jwks') response.end(JSON.stringify(jwks));
      else if (request.url === '/redirect') {
        response.writeHead(302, { Location: `${issuer}/jwks` });
        response.end();
      } else if (request.url === '/large') response.end(JSON.stringify({ keys: [], large: 'x'.repeat(270000) }));
      else
        response.end(
          JSON.stringify(
            discoveryOverride ?? { issuer, jwks_uri: `${issuer}/jwks`, end_session_endpoint: `${issuer}/logout` },
          ),
        );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });
  beforeEach(() => {
    receipts.clear();
    license.missing.clear();
    license.failure = undefined;
    jest.clearAllMocks();
    sessions.revokeSsoSessions.mockResolvedValue(1);
    discoveryOverride = undefined;
    config = {
      ssoProviderId: 1,
      issuer,
      clientId: 'attraccess',
      signingAlgorithms: ['RS256'],
    } as SSOProviderOIDCConfiguration;
    verifier = new OidcTokenVerifier();
    const providers = {
      getProviderByTypeAndIdWithConfiguration: async (type: SSOProviderType, id: number) =>
        type === SSOProviderType.OIDC && id === 1 ? { oidcConfiguration: config } : null,
    } as unknown as SSOService;
    service = new SsoLogoutService(
      providers,
      sessions as unknown as SessionService,
      store as unknown as SessionStore,
      { getUrl: async () => 'https://app.example' } as SettingsService,
      { decrypt: (value: string) => value } as EncryptionService,
      verifier,
      {} as ModuleRef,
      license.service,
    );
  });
  const token = async (overrides: JWTPayload = {}, kid = 'first', signingKey = key.privateKey, algorithm = 'RS256') => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: issuer,
      aud: 'attraccess',
      iat: now,
      exp: now + 120,
      jti: 'receipt',
      sub: 'person',
      sid: 'browser',
      events: event,
      ...overrides,
    })
      .setProtectedHeader({ alg: algorithm, kid })
      .sign(signingKey);
  };

  it('returns to the separate frontend address when Settings has one', async () => {
    await expect(service.returnURL()).resolves.toBe('https://app.example/');
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, frontendUrl: 'https://frontend.example' });
    try {
      await expect(service.returnURL()).resolves.toBe('https://frontend.example/');
    } finally {
      useServerSettings(SERVER_SETTINGS_DEFAULTS);
    }
  });

  it('validates signed server notifications without a cookie, follows both identifiers, and makes duplicates idempotent', async () => {
    const signed = await token();
    await service.backchannel(1, signed);
    expect(sessions.revokeSsoSessions).toHaveBeenCalledWith(
      expect.objectContaining({ protocol: 'OIDC', providerId: 1, issuer, subject: 'person', sid: 'browser' }),
    );
    await service.backchannel(1, signed);
    expect(sessions.revokeSsoSessions).toHaveBeenCalledTimes(1);
    await service.backchannel(1, await token({ jti: 'subject-only', sid: undefined }));
    await service.backchannel(1, await token({ jti: 'sid-only', sub: undefined }));
    expect(sessions.revokeSsoSessions).toHaveBeenCalledTimes(3);
  });

  it('lets an unreachable Valkey surface (503) instead of calling the notification invalid', async () => {
    const unavailable = new Error('Connection is closed.');
    sessions.revokeSsoSessions.mockRejectedValueOnce(unavailable);
    await expect(service.backchannel(1, await token())).rejects.toBe(unavailable);
  });

  it.each([
    { exp: Math.floor(Date.now() / 1000) + 3600 },
    { events: { 'http://schemas.openid.net/event/backchannel-logout': { reason: 'user_logout' } } },
  ])('accepts a fresh signed logout token with permitted lifetime or event extensions: %j', async (claims) => {
    await service.backchannel(1, await token(claims));
    expect(sessions.revokeSsoSessions).toHaveBeenCalledTimes(1);
  });

  it.each([
    { iss: 'https://wrong.example' },
    { aud: 'wrong-client' },
    { iat: undefined },
    { exp: undefined },
    { jti: undefined },
    { events: {} },
    { events: { 'http://schemas.openid.net/event/backchannel-logout': null } },
    { events: { 'http://schemas.openid.net/event/backchannel-logout': 'logout' } },
    { events: { 'http://schemas.openid.net/event/backchannel-logout': [] } },
    { nonce: 'forbidden' },
    { sub: undefined, sid: undefined },
    { sid: 1 },
    { sub: '' },
    { iat: 1, exp: 121 },
    { exp: 1 },
    { iat: 9999999999, exp: 10000000001 },
  ])('rejects invalid claims without revoking anything: %j', async (claims) => {
    await expect(service.backchannel(1, await token(claims as JWTPayload))).rejects.toThrow('Invalid OIDC');
    expect(sessions.revokeSsoSessions).not.toHaveBeenCalled();
  });

  it('rejects unsigned/tampered tokens, disallowed algorithms and the wrong provider', async () => {
    const signed = await token();
    await expect(service.backchannel(1, signed.slice(0, -10) + 'tampered00')).rejects.toThrow();
    await expect(
      service.backchannel(1, await token({}, 'first', (await generateKeyPair('RS512')).privateKey, 'RS512')),
    ).rejects.toThrow();
    await expect(service.backchannel(1, 'e30.e30.')).rejects.toThrow();
    await expect(service.backchannel(2, signed)).rejects.toThrow();
    expect(sessions.revokeSsoSessions).not.toHaveBeenCalled();
  });

  it('refreshes trusted JWKS once for a newly rotated signing key', async () => {
    await verifier.verify(await token(), config, true);
    const rotated = await generateKeyPair('RS256');
    jwks.keys.push({ ...(await exportJWK(rotated.publicKey)), kid: 'rotated', alg: 'RS256' });
    expect((await verifier.verify(await token({}, 'rotated', rotated.privateKey), config, true)).sub).toBe('person');
  });

  it('rejects mismatched discovery identity, redirects and oversized JWKS; accepts changed provider configuration immediately', async () => {
    discoveryOverride = { issuer: 'https://wrong.example', jwks_uri: `${issuer}/jwks` };
    await expect(verifier.metadata(config)).rejects.toThrow('issuer mismatch');
    config.jwksURL = `${issuer}/redirect`;
    config.endSessionURL = `${issuer}/logout`;
    await expect(verifier.verify(await token(), config, true)).rejects.toThrow();
    config.jwksURL = `${issuer}/large`;
    await expect(verifier.verify(await token(), config, true)).rejects.toThrow();
    config.jwksURL = `${issuer}/jwks`;
    expect((await verifier.verify(await token(), config, true)).sub).toBe('person');
  });

  it('constructs an RP redirect and consumes its state independently of the deleted authentication session', async () => {
    const result = await service.prepare({
      protocol: 'OIDC',
      providerId: 1,
      issuer,
      subject: 'person',
      sid: 'browser',
      idTokenEncrypted: 'hint-fixture',
    });
    expect(result.kind).toBe('redirect');
    const url = new URL(result.redirectUrl);
    expect(url.searchParams.get('id_token_hint')).toBe('hint-fixture');
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(
      'https://app.example/api/auth/sso/OIDC/1/post-logout',
    );
    const state = url.searchParams.get('state');
    const returned = new URL(await service.oidcReturn(1, state));
    const resultToken = returned.searchParams.get('ssoLogout');
    expect(resultToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await service.consumeResult(resultToken)).toEqual({ result: 'returned' });
    await expect(service.consumeResult(resultToken)).rejects.toThrow('Expired or consumed');
    await expect(service.consumeResult('fabricated')).rejects.toThrow('Invalid logout result');
    await expect(service.consumeResult('x'.repeat(43))).rejects.toThrow('Expired or consumed');
    await expect(service.oidcReturn(1, state)).rejects.toThrow('Expired or consumed');
    await expect(service.oidcReturn(2, state)).rejects.toThrow();
  });

  it('offers no central logout while the SSO module is missing or cannot be checked', async () => {
    const context: SsoSessionContext = { protocol: 'OIDC', providerId: 1, issuer, subject: 'person', sid: 'browser' };
    await expect(service.capability(context)).resolves.toEqual({ available: true });

    for (const unavailable of [
      () => license.missing.add('sso'),
      () => (license.failure = new Error('database is away')),
    ]) {
      unavailable();
      await expect(service.capability(context)).resolves.toEqual({ available: false, reason: 'provider_unavailable' });
      await expect(service.prepare(context)).resolves.toEqual({ kind: 'local_only', reason: 'provider_unavailable' });
    }
    // Nothing was prepared for the provider.
    expect(receipts.size).toBe(0);
  });

  it('expires callback results and never issues them for uncorrelated returns', async () => {
    await expect(service.oidcReturn(1, 'x'.repeat(43))).rejects.toThrow('Expired or consumed');
    expect(receipts.size).toBe(0);
    const prepared = await service.prepare({ protocol: 'OIDC', providerId: 1, issuer, subject: 'person' });
    expect([...receipts.keys()].some((key) => key.startsWith('logout-result:'))).toBe(false);
    const state = new URL(prepared.redirectUrl).searchParams.get('state');
    const returned = new URL(await service.oidcReturn(1, state));
    const token = returned.searchParams.get('ssoLogout');
    const receipt = receipts.get(`logout-result:${token}`);
    receipt.expiry = Date.now() - 1;
    await expect(service.consumeResult(token)).rejects.toThrow('Expired or consumed');
  });

  it('does not retain state or clear cookies for unmatched unsigned browser notifications', async () => {
    sessions.revokeSsoSessions.mockResolvedValue(0);
    for (let i = 0; i < 25; i++) {
      expect(await service.frontchannel(1, issuer, `unknown-${i}`)).toBe(false);
    }
    expect(receipts.size).toBe(0);
    sessions.revokeSsoSessions.mockResolvedValue(1);
    sessions.getLogoutSession.mockResolvedValue({
      id: 'stable-session',
      ssoContext: {
        protocol: 'OIDC',
        providerId: 1,
        issuer,
        subject: 'person',
        sid: 'matched',
      },
    });
    expect(await service.frontchannel(1, issuer, 'matched', 'cookie')).toBe(true);
    expect(receipts.size).toBe(1);
    expect(await service.frontchannel(1, issuer, 'matched', 'later-cookie')).toBe(false);
    expect(receipts.size).toBe(1);
  });

  it('handles browser session parameters, cookie-only notifications and cookieless notifications without widening scope', async () => {
    const context: SsoSessionContext = { protocol: 'OIDC', providerId: 1, issuer, subject: 'person', sid: 'browser' };
    sessions.getLogoutSession.mockResolvedValue({ id: 'stable-session', ssoContext: context });
    expect(await service.frontchannel(1, issuer, 'browser')).toBe(false);
    expect(sessions.revokeSsoSessions).toHaveBeenCalledWith({
      protocol: 'OIDC',
      providerId: 1,
      issuer,
      sid: 'browser',
    });
    await service.frontchannel(1, issuer, 'browser');
    expect(sessions.revokeSsoSessions).toHaveBeenCalledTimes(1);
    // A new browser login can have the same provider session ID. Replaying the
    // notification must preserve its cookie as well as its stored session.
    expect(await service.frontchannel(1, issuer, 'browser', 'new-cookie')).toBe(false);
    expect(await service.frontchannel(1, undefined, undefined)).toBe(false);
    expect(await service.frontchannel(1, undefined, undefined, 'cookie')).toBe(true);
    expect(sessions.revokeLogoutSession).toHaveBeenCalledWith('stable-session');
    sessions.getLogoutSession.mockResolvedValue({ id: 'other-session', ssoContext: { ...context, providerId: 2 } });
    expect(await service.frontchannel(1, undefined, undefined, 'other-cookie')).toBe(false);
    await expect(service.frontchannel(1, issuer, undefined)).rejects.toThrow();
    await expect(service.frontchannel(1, 'https://wrong.example', 'browser')).rejects.toThrow();
  });
});
