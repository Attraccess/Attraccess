import { canonicalJson, verifyRelease } from './update-signature';
import { signPayload, signText, throwawayKey } from './update-test-keys';
import vectors from './update-signature.vectors.json';

const active = throwawayKey();
const spare = throwawayKey();
const keys = [active.publicKey, spare.publicKey];
const release = vectors.release;

describe('verifyRelease', () => {
  it('keeps accepting the pinned vector, so that installed apps can read what a later signer writes', () => {
    expect(canonicalJson(release)).toBe(vectors.canonical);
    expect(verifyRelease(vectors.token, [vectors.publicKey])).toEqual({ ok: true, release });
  });

  it('accepts the active and the spare key, and no other', () => {
    for (const { privateKey } of [active, spare]) {
      expect(verifyRelease(signPayload(release, privateKey), keys)).toEqual({ ok: true, release });
    }
    expect(verifyRelease(signPayload(release, throwawayKey().privateKey), keys)).toEqual({
      ok: false,
      reason: 'bad-signature',
    });
  });

  it('accepts nothing while no key is set', () => {
    const token = signPayload(release, active.privateKey);
    expect(verifyRelease(token, [null, null])).toEqual({ ok: false, reason: 'no-keys' });
    expect(verifyRelease(token, ['not a key', ''])).toEqual({ ok: false, reason: 'no-keys' });
  });

  it('refuses a changed payload', () => {
    const [, signature] = signPayload(release, active.privateKey).split('.');
    const changed = Buffer.from(canonicalJson({ ...release, version: '9.9.9' })).toString('base64url');
    expect(verifyRelease(`${changed}.${signature}`, keys)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it.each([undefined, null, 42, '', 'abc', 'a.b.c', '.', 'x'.repeat(200_000)])('refuses a malformed token', (token) => {
    expect(verifyRelease(token, keys).ok).toBe(false);
  });

  it.each<[string, unknown]>([
    ['another format', { ...release, format: 'something-else' }],
    ['another version of the format', { ...release, v: 2 }],
    ['an unknown field', { ...release, extra: true }],
    ['no files', { ...release, files: [] }],
    ['a version that is not three numbers', { ...release, version: '1.2.3-rc.1' }],
    ['a size of zero', { ...release, files: [{ ...release.files[0], size: 0 }] }],
    ['a checksum that is no SHA-256', { ...release, files: [{ ...release.files[0], sha256: 'abc' }] }],
    ['not an object', [release]],
  ])('refuses %s, although signed', (_name, payload) => {
    expect(verifyRelease(signPayload(payload, active.privateKey), keys)).toEqual({
      ok: false,
      reason: 'invalid-payload',
    });
  });

  it('refuses another text form of a valid release, and text that is no JSON', () => {
    for (const text of [JSON.stringify(release, null, 2), 'not json']) {
      expect(verifyRelease(signText(text, active.privateKey), keys)).toEqual({ ok: false, reason: 'invalid-payload' });
    }
  });
});
