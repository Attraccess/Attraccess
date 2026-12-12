import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TwoFactorRecovery1797100000000 } from './1797100000000-two-factor-recovery';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

const PERMISSION = 'users.two-factor.reset';
const TABLES = [
  'two_factor_recovery_code',
  'two_factor_admin_code',
  'two_factor_recovery_request',
  'two_factor_user_state',
  'two_factor_identity_check',
];

describe('TwoFactorRecovery1797100000000 (persistence)', () => {
  let source: DataSource;
  const migration = new TwoFactorRecovery1797100000000();
  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const tables = async (): Promise<string[]> =>
    (
      await source.query(`SELECT table_name FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [
        TABLES,
      ])
    ).map((row: { table_name: string }) => row.table_name);
  const hasPendingSecretColumn = async (): Promise<boolean> =>
    (
      await source.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'authentication_detail' AND column_name = 'totpPendingSecret'`,
      )
    ).length === 1;
  const permissionRows = () =>
    source.query(`SELECT "key", "category" FROM "permission" WHERE "key" = $1`, [PERMISSION]);
  const grantedTo = async (): Promise<string[]> =>
    (
      await source.query(
        `SELECT r."key" FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" WHERE rp."permissionKey" = $1 ORDER BY 1`,
        [PERMISSION],
      )
    ).map((row: { key: string }) => row.key);

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('has created every table, the pending secret column and the permission for the administrator role only', async () => {
    expect(await tables()).toEqual([...TABLES].sort());
    expect(await hasPendingSecretColumn()).toBe(true);
    expect(await permissionRows()).toEqual([{ key: PERMISSION, category: 'users' }]);
    expect(await grantedTo()).toEqual(['administrator']);
  });

  it('deletes the rows of a user together with the user', async () => {
    await source.query(
      `INSERT INTO "user" ("id", "username", "email") VALUES (501, 'recovering', 'recovering@example.test')`,
    );
    const now = new Date();
    await source.query(`INSERT INTO "two_factor_recovery_code" ("userId", "codeHash") VALUES (501, 'a')`);
    await source.query(
      `INSERT INTO "two_factor_admin_code" ("userId", "codeHash", "issuedAt", "expiresAt") VALUES (501, 'b', $1, $1)`,
      [now],
    );
    await source.query(
      `INSERT INTO "two_factor_recovery_request" ("userId", "requesterId", "method", "reason", "status", "expiresAt") VALUES (501, 1, 'in_person', 'why', 'pending', $1)`,
      [now],
    );
    await source.query(`INSERT INTO "two_factor_user_state" ("userId") VALUES (501)`);
    await source.query(
      `INSERT INTO "two_factor_identity_check" ("id", "adminId", "userId", "readerId", "status", "armedAt", "armedUntil") VALUES (gen_random_uuid(), 1, 501, 1, 'armed', $1, $1)`,
      [now],
    );

    await source.query(`DELETE FROM "user" WHERE "id" = 501`);

    for (const table of TABLES) {
      expect(await source.query(`SELECT 1 FROM "${table}"`)).toEqual([]);
    }
  });

  it('allows one hash per user and code, and the same hash for two users', async () => {
    await source.query(`INSERT INTO "user" ("id", "username", "email") VALUES (501, 'a', 'a@example.test')`);
    await source.query(`INSERT INTO "user" ("id", "username", "email") VALUES (502, 'b', 'b@example.test')`);
    await source.query(`INSERT INTO "two_factor_recovery_code" ("userId", "codeHash") VALUES (501, 'same')`);
    await source.query(`INSERT INTO "two_factor_recovery_code" ("userId", "codeHash") VALUES (502, 'same')`);

    await expect(
      source.query(`INSERT INTO "two_factor_recovery_code" ("userId", "codeHash") VALUES (501, 'same')`),
    ).rejects.toThrow('IDX_050dfa723fcb8d4ba67e888167');
  });

  it('starts a user state without a recovery pending', async () => {
    await source.query(`INSERT INTO "user" ("id", "username", "email") VALUES (501, 'a', 'a@example.test')`);
    await source.query(`INSERT INTO "two_factor_user_state" ("userId") VALUES (501)`);

    expect(await source.query(`SELECT "recoveryPending" FROM "two_factor_user_state"`)).toEqual([
      { recoveryPending: false },
    ]);
  });

  it('goes down by dropping all of it, and up again', async () => {
    await run('down');

    expect(await tables()).toEqual([]);
    expect(await hasPendingSecretColumn()).toBe(false);
    expect(await permissionRows()).toEqual([]);
    expect(await grantedTo()).toEqual([]);

    await run('up');

    expect(await tables()).toEqual([...TABLES].sort());
    expect(await hasPendingSecretColumn()).toBe(true);
    expect(await grantedTo()).toEqual(['administrator']);
  });

  it('keeps a permission row that already exists, label included', async () => {
    await run('down');
    await source.query(
      `INSERT INTO "permission" ("key", "label", "description", "category") VALUES ($1, 'Custom label', 'Custom', 'users')`,
      [PERMISSION],
    );

    await run('up');

    expect(await source.query(`SELECT "label" FROM "permission" WHERE "key" = $1`, [PERMISSION])).toEqual([
      { label: 'Custom label' },
    ]);
    expect(await grantedTo()).toEqual(['administrator']);
  });
});
