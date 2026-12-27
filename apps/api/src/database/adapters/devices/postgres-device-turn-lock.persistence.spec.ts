import { Client } from 'pg';
import type { DeviceTurnKind } from '../../../devices/desired-state/device-turn-lock.port';
import { eventually } from '../../../devices/testing/device-flow-rig.test-fixture';
import { createTestDatabaseLocation, type TestDatabaseLocation } from '../../../test-utils/test-database';
import { PostgresDeviceTurnLock } from './postgres-device-turn-lock';

describe('the turns of two API instances at one device (PostgreSQL)', () => {
  let database: TestDatabaseLocation;
  let first: PostgresDeviceTurnLock;
  let second: PostgresDeviceTurnLock;
  const configured = process.env.DATABASE_URL;

  beforeEach(async () => {
    database = await createTestDatabaseLocation();
    process.env.DATABASE_URL = database.location;
    first = new PostgresDeviceTurnLock();
    second = new PostgresDeviceTurnLock();
  });
  afterEach(async () => {
    await first.onModuleDestroy();
    await second.onModuleDestroy();
    if (configured === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = configured;
    await database.remove();
  });

  it.each<[DeviceTurnKind, DeviceTurnKind, boolean]>([
    ['set', 'set', false],
    ['set', 'other', true],
    ['other', 'other', true],
    ['restore', 'set', false],
    ['restore', 'other', false],
    ['restore', 'restore', false],
    ['set', 'restore', false],
    ['other', 'restore', false],
  ])('while one has "%s", the other gets "%s": %s', async (held, wanted, together) => {
    const release = await first.tryTake('acme/plug/main', held);
    const beside = await second.tryTake('acme/plug/main', wanted);
    expect(beside !== null).toBe(together);
    await beside?.();
    // Another part is never held up.
    const elsewhere = await second.tryTake('acme/plug/second', wanted);
    expect(elsewhere).not.toBeNull();
    await elsewhere?.();
    await release?.();
    // A turn that was not given leaves nothing behind.
    const after = await second.tryTake('acme/plug/main', wanted);
    expect(after).not.toBeNull();
    await after?.();
    expect(await first.tryTake('acme/plug/main', 'restore')).not.toBeNull();
  });

  it('frees the turns of an instance whose connection is cut, and connects anew', async () => {
    await first.tryTake('acme/plug/main', 'restore');
    const admin = new Client({ connectionString: database.location });
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'attraccess-device-turns' AND datname = current_database()`,
    );
    await admin.end();
    await eventually(async () => expect(await second.tryTake('acme/plug/main', 'set')).not.toBeNull());
    await eventually(async () => expect(await first.tryTake('acme/plug/second', 'set')).not.toBeNull());
  });

  it('gives no turn once it is stopping', async () => {
    await first.onModuleDestroy();
    await expect(first.tryTake('acme/plug/main', 'set')).rejects.toThrow('stopping');
  });
});
