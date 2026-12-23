import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { signKeyList, type KeyListPayload } from '@attraccess/license-server-protocol';
import { SYSTEM_AUDIT_ACTOR } from '../audit/recorder/audit-event';
import { licenseKeyId } from '../license/license.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import type { ManagedLicenseKeyState } from '../settings/license-key-storage';
import { ManagedLicenseKeysService } from './managed-license-keys.service';

function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    seed: privateKey.export({ format: 'jwk' }).d as string,
    publicKey: publicKey.export({ format: 'jwk' }).x as string,
  };
}

describe('ManagedLicenseKeysService', () => {
  const pair = keyPair();
  let stored: ManagedLicenseKeyState | null;
  let manual: string[];
  let events: { emit: jest.Mock };
  let audit: { record: jest.Mock };
  let settings: Record<string, jest.Mock>;
  let service: ManagedLicenseKeysService;

  const list = (over: Partial<KeyListPayload> = {}) =>
    signKeyList(
      {
        format: 'attraccess-key-list',
        v: 1,
        instanceId: 'inst-1',
        version: 1,
        issuedAt: '2026-01-01T00:00:00.000Z',
        keys: [{ lid: 'lid-a', key: 'key-a' }],
        ...over,
      },
      pair.seed,
    );

  beforeEach(() => {
    stored = null;
    manual = ['manual-key'];
    events = { emit: jest.fn() };
    audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
    settings = {
      getManagedLicenseKeyState: jest.fn(async () => stored),
      setManagedLicenseKeyState: jest.fn(async (state: ManagedLicenseKeyState | null) => {
        stored = state;
      }),
      // The manual keys, as the settings service stores them: a write through any of these changes `manual`.
      getLicenseKeys: jest.fn(async () => manual),
      updateLicenseKeys: jest.fn(async (change: (keys: string[]) => string[]) => {
        manual = change(manual);
      }),
      updateSystemSettings: jest.fn(async ({ app = {} }: { app?: { licenseKey?: string } }) => {
        if ('licenseKey' in app) manual = app.licenseKey ? [app.licenseKey] : [];
      }),
    };
    const config = new ConfigService({ app: { LICENSO_PUBLIC_KEY: pair.publicKey } });
    service = new ManagedLicenseKeysService(config, settings as never, events as never, audit as never);
  });

  it('applies a valid list: stores the keys, audits each addition without the key text, emits once', async () => {
    await expect(service.applyKeyList(list(), 'inst-1')).resolves.toEqual({
      applied: true,
      added: 1,
      removed: 0,
      version: 1,
    });
    expect(stored).toEqual({ instanceId: 'inst-1', version: 1, keys: [{ lid: 'lid-a', key: 'key-a' }] });
    expect(audit.record).toHaveBeenCalledTimes(1);
    const entry = audit.record.mock.calls[0][0];
    expect(entry).toMatchObject({
      action: 'settings.managed_license_key.added',
      actor: SYSTEM_AUDIT_ACTOR,
      details: {
        settingKey: 'app.managedLicenseKeys',
        licenseId: 'lid-a',
        licenseKeyId: licenseKeyId('key-a'),
        licenseKeyKind: 'commercial',
        origin: 'license-server',
      },
    });
    expect(JSON.stringify(entry)).not.toContain('key-a"');
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_EVENT);
    expect(manual).toEqual(['manual-key']);
    expect(settings.updateLicenseKeys).not.toHaveBeenCalled();
    expect(settings.updateSystemSettings).not.toHaveBeenCalled();
  });

  it('never touches the manual keys, also when a list removes every managed key', async () => {
    await service.applyKeyList(list({ keys: [{ lid: 'lid-m', key: 'manual-key' }] }), 'inst-1');
    await service.applyKeyList(list({ version: 2, keys: [] }), 'inst-1');
    expect(manual).toEqual(['manual-key']);
    expect(stored?.keys).toEqual([]);
  });

  it('stores nothing when the node may no longer apply lists by the time the list was checked', async () => {
    await expect(service.applyKeyList(list(), 'inst-1', () => false)).resolves.toEqual({
      applied: false,
      reason: 'superseded',
    });
    expect(stored).toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('replaces the keys: new ones are added, missing ones removed, kept ones are not audited', async () => {
    await service.applyKeyList(
      list({
        keys: [
          { lid: 'lid-a', key: 'key-a' },
          { lid: 'lid-b', key: 'key-b' },
        ],
      }),
      'inst-1',
    );
    audit.record.mockClear();
    events.emit.mockClear();
    const outcome = await service.applyKeyList(
      list({
        version: 2,
        keys: [
          { lid: 'lid-b', key: 'key-b' },
          { lid: 'lid-c', key: 'key-c' },
        ],
      }),
      'inst-1',
    );
    expect(outcome).toMatchObject({ applied: true, added: 1, removed: 1, version: 2 });
    expect(audit.record.mock.calls.map(([call]) => [call.action, call.details.licenseId])).toEqual([
      ['settings.managed_license_key.added', 'lid-c'],
      ['settings.managed_license_key.removed', 'lid-a'],
    ]);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('removes every key on an empty list (an unverified instance)', async () => {
    await service.applyKeyList(list(), 'inst-1');
    await expect(service.applyKeyList(list({ version: 2, keys: [] }), 'inst-1')).resolves.toMatchObject({
      applied: true,
      removed: 1,
    });
    expect(stored?.keys).toEqual([]);
  });

  it('changes nothing for a list signed by another key, a tampered one, or garbage', async () => {
    const other = keyPair();
    const foreign = signKeyList(
      { format: 'attraccess-key-list', v: 1, instanceId: 'inst-1', version: 9, issuedAt: 'x', keys: [] },
      other.seed,
    );
    for (const token of [foreign, `${list().split('.')[0]}.AAAA`, 'garbage', '']) {
      await expect(service.applyKeyList(token, 'inst-1')).resolves.toMatchObject({ applied: false });
    }
    expect(stored).toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rejects a list for another instance', async () => {
    await expect(service.applyKeyList(list({ instanceId: 'someone-else' }), 'inst-1')).resolves.toEqual({
      applied: false,
      reason: 'wrong-instance',
    });
    expect(stored).toBeNull();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rejects an older or equal version, and keeps what is stored', async () => {
    await service.applyKeyList(list({ version: 5 }), 'inst-1');
    events.emit.mockClear();
    for (const version of [5, 4, 1]) {
      await expect(
        service.applyKeyList(list({ version, keys: [{ lid: 'x', key: 'evil' }] }), 'inst-1'),
      ).resolves.toEqual({ applied: false, reason: 'not-newer' });
    }
    expect(stored?.version).toBe(5);
    expect(stored?.keys).toEqual([{ lid: 'lid-a', key: 'key-a' }]);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('accepts a lower version from a new registration, and reports 0 as known version for it', async () => {
    await service.applyKeyList(list({ version: 7 }), 'inst-1');
    await expect(service.knownVersion('inst-1')).resolves.toBe(7);
    await expect(service.knownVersion('inst-2')).resolves.toBe(0);
    await expect(
      service.applyKeyList(list({ instanceId: 'inst-2', version: 1, keys: [] }), 'inst-2'),
    ).resolves.toMatchObject({ applied: true, removed: 1 });
  });

  it('still applies the list when an audit write fails', async () => {
    audit.record.mockRejectedValue(new Error('db down'));
    await expect(service.applyKeyList(list(), 'inst-1')).resolves.toMatchObject({ applied: true });
    expect(stored?.version).toBe(1);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });
});
