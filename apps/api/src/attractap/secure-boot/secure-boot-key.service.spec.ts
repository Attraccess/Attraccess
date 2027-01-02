import { generateKeyPair, KeyObject } from 'crypto';
import { promisify } from 'util';
import type { TransactionScope } from '../../database/unit-of-work';
import { EncryptionService } from '../../encryption/encryption.service';
import type { AuditEvent } from '../../audit/recorder/audit-event';
import { FakeSecureBootKeyStore, FakeUnitOfWork } from '../attractap-fake-stores.test-fixture';
import { SecureBootKeyService } from './secure-boot-key.service';

jest.setTimeout(120_000);

const PASSPHRASE = 'correct horse battery';
const ACTOR = { id: 7, authenticationMethod: 'session' as const };

// RSA-3072 generation takes seconds per key; the tests draw from a pool made once, in rotation.
const pool: KeyObject[] = [];
let next = 0;
beforeAll(async () => {
  const generate = promisify(generateKeyPair);
  const pairs = await Promise.all(Array.from({ length: 4 }, () => generate('rsa', { modulusLength: 3072 })));
  pool.push(...pairs.map((pair) => pair.privateKey));
  jest
    .spyOn(SecureBootKeyService.prototype as unknown as { generate: () => Promise<KeyObject> }, 'generate')
    .mockImplementation(async () => pool[next++ % pool.length]);
});

function setup() {
  const store = new FakeSecureBootKeyStore();
  const unitOfWork = new FakeUnitOfWork();
  const events: Array<{ event: AuditEvent; scope?: TransactionScope }> = [];
  const audit = {
    record: jest.fn(async (event: AuditEvent, scope?: TransactionScope) => void events.push({ event, scope })),
  };
  const encryption = new EncryptionService({ get: () => ({ MAIN_SECRET: 'test-secret' }) } as never);
  const guard = { active: false, conversionActive: jest.fn(async () => guard.active) };
  const service = new SecureBootKeyService(store, unitOfWork, encryption, audit as never, guard);
  return { store, unitOfWork, events, service, audit, guard };
}

describe('SecureBootKeyService (against the key store port)', () => {
  it('refuses to replace or restore the keys while a conversion is running', async () => {
    const { service, guard, events } = setup();
    await service.createKeys(ACTOR);
    const backup = await service.downloadSigningKeyBackup(PASSPHRASE, ACTOR);
    events.length = 0;
    guard.active = true;
    await expect(service.createKeys(ACTOR)).rejects.toThrow('while a reader is being secured');
    await expect(service.restore('signing-backup', backup.pem, PASSPHRASE, ACTOR)).rejects.toThrow(
      'while a reader is being secured',
    );
    expect(events).toEqual([]);
  });

  it('confirms the conversion keys before a burn only while they are current and held', async () => {
    const { service, store } = setup();
    await service.createKeys(ACTOR);
    const keyOf = (role: string) => store.keys.find((key) => key.role === role) as (typeof store.keys)[number];
    const digests = { digest0: keyOf('signing').digest, digest1: keyOf('recovery').digest };
    await expect(service.conversionKeysCurrent(digests)).resolves.toBe(true);
    await expect(service.conversionKeysCurrent({ ...digests, digest1: 'a'.repeat(64) })).resolves.toBe(false);
    keyOf('signing').privateKeyEncrypted = 'garbage';
    await expect(service.conversionKeysCurrent(digests)).resolves.toBe(false);
  });

  it('keeps exactly one key pair when key creation is requested concurrently', async () => {
    const { store, service } = setup();
    await Promise.all([service.createKeys(ACTOR), service.createKeys(ACTOR), service.createKeys(ACTOR)]);
    expect(store.keys.filter((key) => key.role === 'signing')).toHaveLength(1);
    expect(store.keys.filter((key) => key.role === 'recovery')).toHaveLength(1);
  });

  it('selects the signing key of the digest a reader has burned, in any letter case', async () => {
    const { service } = setup();
    await service.createKeys(ACTOR);
    const state = await service.getState();
    const reader = {
      secureBootDigest0: state.signingKey?.digest.toUpperCase(),
      secureBootDigest1: null,
      secureBootSignerDigest: null,
    };
    expect(await service.signingKeyForReader(reader)).not.toBeNull();
    expect(await service.signingKeyForReader({ ...reader, secureBootDigest0: 'f'.repeat(64) })).toBeNull();
    expect(await service.signingKeyForReader({ ...reader, secureBootDigest0: null })).toBeNull();
  });
});
