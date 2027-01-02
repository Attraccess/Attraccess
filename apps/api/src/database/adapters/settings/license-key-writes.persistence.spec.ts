// License key changes from several API nodes against one real PostgreSQL database: none may lose another's key.
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { Setting } from '@attraccess/database-entities';
import { EncryptionService } from '../../../encryption/encryption.service';
import { LicenseKeyChangeRelay } from '../../../license/license-key-change-relay';
import { APP_KEYS, APP_PARENT, LICENSE_KEY_CHANGED_EVENT } from '../../../settings/constants';
import { SettingsService } from '../../../settings/settings.service';
import { SettingsStoreService } from '../../../settings/settings-store.service';
import { TransactionHandles } from '../common/transaction-handles';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TypeOrmSettingsRows } from './typeorm-settings-rows';

jest.setTimeout(60_000);

const encryption = new EncryptionService(new ConfigService({ app: { MAIN_SECRET: 'license-key-writes' } }));

/** One API node: its own connection pool, settings cache and in-process write chain. */
const nodeOn = (source: DataSource) => {
  const unitOfWork = unitOfWorkFor(source);
  const rows = new TypeOrmSettingsRows(source.getRepository(Setting), new TransactionHandles(unitOfWork), unitOfWork);
  const store = new SettingsStoreService(rows, encryption);
  return new SettingsService({} as never, store, {} as never);
};

const add = (key: string) => (keys: string[]) => [...keys, key];

describe('license key writes on real PostgreSQL', () => {
  let fixture: PostgresDatabaseFixture;
  let first: DataSource;
  let second: DataSource;

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    first = await fixture.open();
    second = await fixture.open();
  });

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    await first.getRepository(Setting).delete({ parent: APP_PARENT });
  });

  /** What a node that never cached anything reads. */
  const stored = () => nodeOn(first).getLicenseKeys();

  it('keeps the key another node added after this node cached the keys', async () => {
    const a = nodeOn(first);
    const b = nodeOn(second);
    expect(await b.getLicenseKeys()).toEqual([]);

    await a.updateLicenseKeys(add('key-1'));
    await b.updateLicenseKeys(add('key-2'));

    expect((await stored()).sort()).toEqual(['key-1', 'key-2']);
  });

  it('keeps every key when two nodes add keys at the same time', async () => {
    const a = nodeOn(first);
    const b = nodeOn(second);
    const expected: string[] = [];
    for (let round = 0; round < 5; round++) {
      await Promise.all([a.updateLicenseKeys(add(`a-${round}`)), b.updateLicenseKeys(add(`b-${round}`))]);
      expected.push(`a-${round}`, `b-${round}`);
    }

    expect((await stored()).sort()).toEqual(expected.sort());
  });

  it('leaves the keys unchanged when the change throws', async () => {
    const a = nodeOn(first);
    await a.updateLicenseKeys(add('key-1'));

    await expect(
      a.updateLicenseKeys(() => {
        throw new Error('not allowed');
      }),
    ).rejects.toThrow('not allowed');

    expect(await stored()).toEqual(['key-1']);
  });

  it('reads the old single key setting and removes it with the first written list', async () => {
    await first.getRepository(Setting).insert({
      parent: APP_PARENT,
      key: APP_KEYS.licenseKey,
      value: encryption.encrypt('legacy-key'),
    });
    const a = nodeOn(first);

    await a.updateLicenseKeys(add('key-1'));

    expect(await stored()).toEqual(['legacy-key', 'key-1']);
    expect(await first.getRepository(Setting).findOneBy({ parent: APP_PARENT, key: APP_KEYS.licenseKey })).toBeNull();
  });

  describe('module switches', () => {
    const switchedOff = () => nodeOn(first).getDisabledLicenseModules();

    it('keeps every switch when two nodes switch modules at the same time', async () => {
      const a = nodeOn(first);
      const b = nodeOn(second);
      const modules = ['attractap', 'billing', 'maintenance', 'scada', 'sso', 'wago'];
      for (const enabled of [false, true]) {
        for (let index = 0; index < modules.length; index += 2) {
          await Promise.all([
            a.setLicenseModuleEnabled(modules[index], enabled),
            b.setLicenseModuleEnabled(modules[index + 1], enabled),
          ]);
        }
        expect(await switchedOff()).toEqual(enabled ? [] : modules);
      }
    });

    it('tells only one of two nodes that switch the same module off that it was on', async () => {
      const results = await Promise.all([
        nodeOn(first).setLicenseModuleEnabled('billing', false),
        nodeOn(second).setLicenseModuleEnabled('billing', false),
      ]);
      expect(results.sort()).toEqual([false, true]);
    });

    it('reaches a node that cached the switches once the relay makes it forget them', async () => {
      const a = nodeOn(first);
      const b = nodeOn(second);
      const handlers: Array<() => void> = [];
      const clusterOf = (onBroadcast: () => void) =>
        ({
          enabled: true,
          bus: { on: (_type: string, handler: () => void) => handlers.push(handler), broadcast: onBroadcast },
        }) as never;
      const events = new EventEmitter2();
      const relayed = jest.fn();
      events.on(LICENSE_KEY_CHANGED_EVENT, relayed);
      new LicenseKeyChangeRelay(events, b, clusterOf(jest.fn())).onModuleInit();
      const sender = new LicenseKeyChangeRelay(
        new EventEmitter2(),
        a,
        clusterOf(() => handlers.forEach((handler) => handler())),
      );
      expect(await b.getDisabledLicenseModules()).toEqual([]);

      await a.setLicenseModuleEnabled('sso', false);
      expect(await b.getDisabledLicenseModules()).toEqual([]);
      sender.onLicenseKeyChanged('stored');

      expect(relayed).toHaveBeenCalledWith('remote');
      expect(await b.getDisabledLicenseModules()).toEqual(['sso']);
    });
  });
});
