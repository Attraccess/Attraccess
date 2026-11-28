import { SamlRequestIdCache } from './saml-request-id-cache';
import { SAML_LOGIN_LIFETIME_MS } from './saml.types';
import { SamlResponseCheck } from './saml-response-check';
import type { SessionStore } from '../../session-store/session-store';

describe('SamlRequestIdCache', () => {
  const store = {
    putEphemeralState: jest.fn(async () => true),
    getEphemeralState: jest.fn(async () => '2026-11-28T00:00:00Z'),
    takeLogoutState: jest.fn(async () => '2026-11-28T00:00:00Z'),
  };
  beforeEach(() => jest.clearAllMocks());
  const cache = (bound?: string) => new SamlRequestIdCache(store as unknown as SessionStore, 4, bound);

  it('saves request IDs per provider for the sign-in lifetime', async () => {
    const now = Date.now();
    await expect(cache().saveAsync('_id', 'instant')).resolves.toMatchObject({ value: 'instant' });
    const [key, value, expiresAt] = store.putEphemeralState.mock.calls[0] as unknown as [string, string, number];
    expect([key, value]).toEqual(['saml-login:4:_id', 'instant']);
    expect(expiresAt).toBeGreaterThanOrEqual(now + SAML_LOGIN_LIFETIME_MS);
  });

  it('reports a request ID that could not be saved', async () => {
    store.putEphemeralState.mockResolvedValueOnce(false);
    await expect(cache().saveAsync('_id', 'instant')).resolves.toBeNull();
  });

  it('reads and consumes only the request ID this browser’s sign-in names', async () => {
    const bound = cache('_mine');
    await expect(bound.getAsync('_mine')).resolves.toBe('2026-11-28T00:00:00Z');
    await expect(bound.consumeAsync('_mine')).resolves.toBe('2026-11-28T00:00:00Z');
    await expect(bound.removeAsync('_mine')).resolves.toBe('2026-11-28T00:00:00Z');
    expect(store.takeLogoutState).toHaveBeenCalledWith('saml-login:4:_mine');
    store.takeLogoutState.mockClear();
    for (const other of ['_theirs', null]) {
      await expect(bound.getAsync(other as string)).resolves.toBeNull();
      await expect(bound.consumeAsync(other as string)).resolves.toBeNull();
      await expect(bound.removeAsync(other)).resolves.toBeNull();
    }
    await expect(cache().getAsync('_mine')).resolves.toBeNull();
    expect(store.getEphemeralState).toHaveBeenCalledTimes(1);
    expect(store.takeLogoutState).not.toHaveBeenCalled();
  });

  it('records received assertions once, until they expire', async () => {
    await expect(cache().saveIfAbsentAsync('["assertion","idp","_a"]', 'at', 123)).resolves.toBe(true);
    expect(store.putEphemeralState).toHaveBeenCalledWith('saml-login:4:["assertion","idp","_a"]', 'at', 123);
  });

  it('reports an assertion it has already seen', async () => {
    store.putEphemeralState.mockResolvedValueOnce(false);
    await expect(cache().saveIfAbsentAsync('["assertion","idp","_a"]', 'at', 123)).resolves.toBe(false);
  });

  it('tags store faults, so they are not taken for a refused response', async () => {
    const fault = () => Promise.reject(new Error('connection terminated'));
    store.putEphemeralState.mockImplementationOnce(fault).mockImplementationOnce(fault);
    store.getEphemeralState.mockImplementationOnce(fault);
    store.takeLogoutState.mockImplementationOnce(fault);
    const validating = {};
    SamlResponseCheck.validating(validating);
    for (const call of [
      () => cache().saveAsync('_id', 'instant'),
      () => cache().saveIfAbsentAsync('k', 'v', 1),
      () => cache('_id').getAsync('_id'),
      () => cache('_id').consumeAsync('_id'),
    ]) {
      const error = await call().then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect(SamlResponseCheck.isRefused(validating, error)).toBe(false);
    }
  });
});
