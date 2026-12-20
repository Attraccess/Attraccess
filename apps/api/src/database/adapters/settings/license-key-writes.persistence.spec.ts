// License key changes from several API nodes against one real PostgreSQL database: none may lose another's key.
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Setting } from '@attraccess/database-entities';
import { EncryptionService } from '../../../encryption/encryption.service';
import { APP_KEYS, APP_PARENT } from '../../../settings/constants';
import { SettingsService } from '../../../settings/settings.service';
import { SettingsStoreService } from '../../../settings/settings-store.service';
import { TransactionHandles } from '../common/transaction-handles';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TypeOrmSettingsRows } from './typeorm-settings-rows';

jest.setTimeout(60_000);

const encryption = new EncryptionService(new ConfigService({ app: { AUTH_SESSION_SECRET: 'license-key-writes' } }));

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
});
