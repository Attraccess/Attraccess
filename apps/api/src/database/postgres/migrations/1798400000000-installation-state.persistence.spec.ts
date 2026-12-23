import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { PostgresBaseline1760000000000 } from './1760000000000-baseline';
import { InstallationState1798400000000 } from './1798400000000-installation-state';

jest.setTimeout(120_000);

describe('InstallationState1798400000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: [PostgresBaseline1760000000000], migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const runMigration = async () => {
    const runner = source.createQueryRunner();
    try {
      await new InstallationState1798400000000().up(runner);
    } finally {
      await runner.release();
    }
  };
  const stored = () =>
    source.query(`SELECT "value" FROM "setting" WHERE "parent" = 'installation' AND "key" = 'setup_completed'`);
  const addUser = (verified: boolean, deleted = false) =>
    source.query(
      `INSERT INTO "user" ("username", "email", "isEmailVerified", "deletedAt")
       VALUES ('member', 'member@example.com', $1, $2)`,
      [verified, deleted ? new Date() : null],
    );

  it('stores nothing on an empty database', async () => {
    await runMigration();
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['a verified account', true, false],
    ['an unverified account', false, false],
    ['only a deleted account', false, true],
  ])('records the state for an instance with %s', async (_label, verified, deleted) => {
    await addUser(verified, deleted);
    await runMigration();
    expect(await stored()).toEqual([{ value: 'true' }]);
  });

  it('keeps a stored value and may run twice', async () => {
    await addUser(true);
    await source.query(
      `INSERT INTO "setting" ("parent", "key", "value") VALUES ('installation', 'setup_completed', 'kept')`,
    );
    await runMigration();
    await runMigration();
    expect(await stored()).toEqual([{ value: 'kept' }]);
  });
});
