import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import {
  KEY_LIST_MAX_KEYS,
  KEY_LIST_SIGNATURE_CONTEXT,
  buildLicensoDeviceId,
  canonicalJson,
  registerRequestSchema,
  registerResponseSchema,
  signKeyList,
  syncRequestSchema,
  syncResponseSchema,
  telemetryReportSchema,
  telemetryResponseSchema,
  verifyKeyList,
  type KeyListPayload,
} from './index';

function throwawayKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'jwk' }).d as string;
  const raw = publicKey.export({ format: 'jwk' }).x as string;
  return { privateKey, publicKey, seed, raw };
}

const payload = (over: Partial<KeyListPayload> = {}): KeyListPayload => ({
  format: 'attraccess-key-list',
  v: 1,
  instanceId: 'inst-1',
  version: 3,
  issuedAt: '2026-01-01T00:00:00.000Z',
  keys: [{ lid: 'a', key: 'LCN.x.y.z' }],
  ...over,
});

/** A Licenso token signature, made the way Licenso does: over `<header>.<payload>`. */
function licensoSignature(seed: string, raw: string, message: string): Buffer {
  const key = createPrivateKey({ key: { kty: 'OKP', crv: 'Ed25519', d: seed, x: raw }, format: 'jwk' });
  return sign(null, Buffer.from(message), key);
}

describe('key list', () => {
  const keys = throwawayKeys();

  it('round-trips', () => {
    const result = verifyKeyList(signKeyList(payload(), keys.seed), keys.raw);
    expect(result).toEqual({ ok: true, payload: payload() });
  });

  it('rejects a list signed by another key', () => {
    const other = throwawayKeys();
    expect(verifyKeyList(signKeyList(payload(), other.seed), keys.raw)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('rejects a tampered payload and a tampered signature', () => {
    const [body, sig] = signKeyList(payload(), keys.seed).split('.');
    const forged = Buffer.from(canonicalJson(payload({ version: 99 }))).toString('base64url');
    expect(verifyKeyList(`${forged}.${sig}`, keys.raw)).toEqual({ ok: false, reason: 'bad-signature' });
    const flipped = Buffer.from(sig, 'base64url');
    flipped[0] ^= 1;
    expect(verifyKeyList(`${body}.${flipped.toString('base64url')}`, keys.raw).ok).toBe(false);
  });

  it('rejects malformed input without throwing', () => {
    for (const bad of ['', 'abc', 'a.b.c', '.', 'a.', '💥.💥'])
      expect(verifyKeyList(bad, keys.raw)).toMatchObject({ ok: false });
    expect(verifyKeyList(signKeyList(payload(), keys.seed), 'short')).toMatchObject({ ok: false });
  });

  it('rejects a Licenso token signature used as a list', () => {
    const header = Buffer.from('{"v":1,"alg":"Ed25519"}').toString('base64url');
    const body = Buffer.from(canonicalJson(payload())).toString('base64url');
    const tokenSignature = licensoSignature(keys.seed, keys.raw, `${header}.${body}`);
    const asList = `${body}.${tokenSignature.toString('base64url')}`;
    expect(verifyKeyList(asList, keys.raw)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('rejects a list signature used as a Licenso token', () => {
    const [body, sig] = signKeyList(payload(), keys.seed).split('.');
    const header = Buffer.from('{"v":1,"alg":"Ed25519"}').toString('base64url');
    // What Licenso's verifier checks: the signature over `<header>.<payload>`.
    const valid = verify(
      null,
      Buffer.from(`${header}.${body}`),
      createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: keys.raw }, format: 'jwk' }),
      Buffer.from(sig, 'base64url'),
    );
    expect(valid).toBe(false);
    expect(KEY_LIST_SIGNATURE_CONTEXT).toContain(':');
  });

  describe('against real Licenso tokens', () => {
    const deviceId = 'att.example.com';
    // ESM-only packages, loaded the way the API and the server load them.
    const licensoToken = async () => {
      const { createLicense } = await import('@licenso/manager');
      return createLicense(
        { deviceIdentifier: deviceId, modules: { attractap: true }, usageLimits: {}, lid: 'lic-1' },
        { privateKeyBytes: Buffer.from(keys.seed, 'base64url'), lifetimeSeconds: 3600 },
      );
    };

    it('never accepts a Licenso token, or its signature, as a key list', async () => {
      const token = await licensoToken();
      const { verifyLicense } = await import('@licenso/client');
      // The token is genuine: Licenso accepts it with the same key.
      expect((await verifyLicense(token, keys.raw, deviceId)).valid).toBe(true);
      expect(verifyKeyList(token, keys.raw).ok).toBe(false);
      // Its payload with its signature, in the key-list shape.
      const [, , body, signature] = token.split('.');
      expect(verifyKeyList(`${body}.${signature}`, keys.raw)).toEqual({ ok: false, reason: 'bad-signature' });
    });

    it('is never accepted by Licenso as a license key', async () => {
      const { verifyLicense } = await import('@licenso/client');
      const list = signKeyList(payload({ keys: [{ lid: 'lic-1', key: await licensoToken() }] }), keys.seed);
      const [body, signature] = list.split('.');
      const licensoHeader = (await licensoToken()).split('.')[1];
      for (const candidate of [list, `LCN.${licensoHeader}.${body}.${signature}`]) {
        for (const device of [deviceId, 'unknown']) {
          expect((await verifyLicense(candidate, keys.raw, device)).valid).toBe(false);
        }
      }
    });
  });

  it('refuses to sign or accept invalid payloads', () => {
    const tooMany = Array.from({ length: KEY_LIST_MAX_KEYS + 1 }, (_, i) => ({ lid: `l${i}`, key: 'k' }));
    expect(() => signKeyList(payload({ keys: tooMany }), keys.seed)).toThrow();
    expect(() => signKeyList(payload({ version: 0 }), keys.seed)).toThrow();
    expect(() => signKeyList(payload({ version: 1.5 }), keys.seed)).toThrow();
    expect(() => signKeyList(payload(), 'short')).toThrow();
    // Signed by the right key but not a valid list.
    const bad = canonicalJson({ ...payload(), extra: true });
    const sig = sign(null, Buffer.from(`${KEY_LIST_SIGNATURE_CONTEXT}${bad}`), keys.privateKey);
    expect(verifyKeyList(`${Buffer.from(bad).toString('base64url')}.${sig.toString('base64url')}`, keys.raw)).toEqual({
      ok: false,
      reason: 'invalid-payload',
    });
    // Valid fields, but not canonical text.
    const loose = JSON.stringify(payload(), null, 2);
    const looseSig = sign(null, Buffer.from(`${KEY_LIST_SIGNATURE_CONTEXT}${loose}`), keys.privateKey);
    expect(
      verifyKeyList(`${Buffer.from(loose).toString('base64url')}.${looseSig.toString('base64url')}`, keys.raw),
    ).toEqual({ ok: false, reason: 'invalid-payload' });
  });

  it('accepts raw key bytes as well as base64url', () => {
    const token = signKeyList(payload(), Buffer.from(keys.seed, 'base64url'));
    expect(verifyKeyList(token, Buffer.from(keys.raw, 'base64url')).ok).toBe(true);
  });
});

describe('canonicalJson', () => {
  it('sorts keys recursively and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: undefined }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"z":1}]},"b":1}',
    );
    expect(canonicalJson([undefined])).toBe('[null]');
    expect(() => canonicalJson(undefined)).toThrow();
  });
});

describe('buildLicensoDeviceId', () => {
  it.each([
    [null, 'unknown'],
    [undefined, 'unknown'],
    ['', 'unknown'],
    ['https://att.example.com', 'att.example.com'],
    ['http://att.example.com:3000', 'att.example.com:3000'],
    ['att.example.com', 'att.example.com'],
  ])('%s -> %s', (input, expected) => {
    expect(buildLicensoDeviceId(input)).toBe(expected);
  });
});

describe('messages', () => {
  it('validates register and sync', () => {
    expect(registerRequestSchema.safeParse({ url: null, version: '2.0.0', protocolVersion: 1 }).success).toBe(true);
    expect(registerRequestSchema.safeParse({ url: 'x', version: '', protocolVersion: 1 }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ url: 'x', version: '1', protocolVersion: 1, extra: 1 }).success).toBe(
      false,
    );
    expect(syncResponseSchema.safeParse({ changed: false }).success).toBe(true);
    expect(syncResponseSchema.safeParse({ changed: true }).success).toBe(false);
    expect(syncResponseSchema.safeParse({ changed: true, keyList: 'a.b' }).success).toBe(true);
    expect(syncRequestSchema.safeParse({ url: null, version: '1', knownKeyListVersion: 0, extra: 1 }).success).toBe(
      false,
    );
  });

  it('accepts answers with fields a newer server adds, and drops them', () => {
    expect(registerResponseSchema.parse({ instanceId: 'i', instanceSecret: 's'.repeat(16), motd: 'hi' })).toEqual({
      instanceId: 'i',
      instanceSecret: 's'.repeat(16),
    });
    expect(syncResponseSchema.parse({ changed: false, nextSyncInSeconds: 60 })).toEqual({ changed: false });
    expect(syncResponseSchema.parse({ changed: true, keyList: 'a.b', note: 'x' })).toEqual({
      changed: true,
      keyList: 'a.b',
    });
    expect(telemetryResponseSchema.parse({ status: 'received', receivedAt: 'now' })).toEqual({ status: 'received' });
    // Known fields are still checked.
    expect(telemetryResponseSchema.safeParse({ status: 'maybe' }).success).toBe(false);
  });
});

describe('telemetry', () => {
  const report = {
    protocolVersion: 1,
    day: '2026-01-01',
    install: { attraccessVersion: '2.0.0', method: 'docker', nodeVersion: '22.0.0', uptimeSeconds: 5, language: 'en' },
    size: { users: 1, resources: 2, readers: 3, groups: 4, plugins: [{ name: 'wago', version: '1.0.0' }] },
    activity: { usageSessions: 1, usageMinutes: 10, cardSignIns: 2, activeUsers: 1 },
    license: {
      state: 'commercial',
      modules: ['attractap'],
      usage: { users: { count: 1, limit: 10 }, resources: { count: 2, limit: null } },
    },
  };

  it('accepts a report', () => {
    expect(telemetryReportSchema.safeParse(report).success).toBe(true);
  });

  it('carries no email, name or id field anywhere', () => {
    const fields: string[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (value && typeof value === 'object')
        for (const [key, child] of Object.entries(value)) {
          fields.push(key);
          walk(child);
        }
    };
    walk(telemetryReportSchema.parse(report));
    expect(
      fields.filter((name) => /mail|name$|^id$|Id$|user(name)?$|text|note/i.test(name) && name !== 'name'),
    ).toEqual([]);
    // Any extra field is refused, at every level.
    expect(telemetryReportSchema.safeParse({ ...report, email: 'a@b.c' }).success).toBe(false);
    expect(telemetryReportSchema.safeParse({ ...report, size: { ...report.size, userNames: [] } }).success).toBe(false);
    expect(telemetryReportSchema.safeParse({ ...report, activity: { ...report.activity, userId: 1 } }).success).toBe(
      false,
    );
  });
});
