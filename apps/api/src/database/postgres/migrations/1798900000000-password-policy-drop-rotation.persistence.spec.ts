import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { PostgresBaseline1760000000000 } from './1760000000000-baseline';
import { PasswordPolicyDropRotation1798900000000 } from './1798900000000-password-policy-drop-rotation';

jest.setTimeout(120_000);

const TABLES = ['password_policy', 'password_policy_override'];

const rotationColumns = (source: DataSource) =>
  source.query(
    `SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns
     WHERE column_name = 'rotationDays' AND table_schema = current_schema() ORDER BY table_name`,
  );

describe('PasswordPolicyDropRotation1798900000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: [PostgresBaseline1760000000000], migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('drops stored intervals, keeps the other rules and restores the columns on the way down', async () => {
    const before = await rotationColumns(source);
    expect(before.map((column: { table_name: string }) => column.table_name)).toEqual(TABLES);
    await source.query(`UPDATE "password_policy" SET "rotationDays" = 90, "minLength" = 14, "historySize" = 5`);
    await source.query(
      `INSERT INTO "password_policy_override" ("role", "minLength", "rotationDays", "version") VALUES ('admin', 16, 30, 1)`,
    );
    const migration = new PasswordPolicyDropRotation1798900000000();
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
      expect(await rotationColumns(source)).toEqual([]);
      expect(await source.query(`SELECT "minLength", "historySize" FROM "password_policy"`)).toEqual([
        { minLength: 14, historySize: 5 },
      ]);
      expect(await source.query(`SELECT "role", "minLength" FROM "password_policy_override"`)).toEqual([
        { role: 'admin', minLength: 16 },
      ]);

      await migration.down(runner);
      expect(await rotationColumns(source)).toEqual(
        before.map((column: { table_name: string; column_default: string | null }) => ({
          ...column,
          // The baseline quotes the default; both spellings are the integer 0.
          column_default: column.column_default === null ? null : '0',
        })),
      );
      expect(await source.query(`SELECT "rotationDays" FROM "password_policy"`)).toEqual([{ rotationDays: 0 }]);
      expect(await source.query(`SELECT "rotationDays" FROM "password_policy_override"`)).toEqual([
        { rotationDays: null },
      ]);
      await migration.up(runner);
      expect(await rotationColumns(source)).toEqual([]);
    } finally {
      await runner.release();
    }
  });
});
