import { readFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import { readDefaultLayoutBody } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { EmailLayoutWebsiteLink1797300000000 } from './1797300000000-email-layout-website-link';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

describe('EmailLayoutWebsiteLink1797300000000 (persistence)', () => {
  let source: DataSource;
  const migration = new EmailLayoutWebsiteLink1797300000000();
  const run = async () => {
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
    } finally {
      await runner.release();
    }
  };
  const stored = async (): Promise<string | undefined> =>
    (await source.query(`SELECT "value" FROM "setting" WHERE "parent" = 'email_layout' AND "key" = 'body'`))[0]?.value;
  const store = (value: string) =>
    source.query(`UPDATE "setting" SET "value" = $1 WHERE "parent" = 'email_layout' AND "key" = 'body'`, [value]);

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(EmailLayoutWebsiteLink1797300000000);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('seeds a fresh database with the attraccess.com layout', async () => {
    const layout = (await stored()) as string;

    expect(layout).not.toContain('attraccess.org');
    // The footer label became a variable in 1797700000001, which this fresh install has not run yet.
    const withoutLabelVariable = readDefaultLayoutBody().replace(
      '{{host.notificationPreferencesLabel}}',
      'Notification preferences',
    );
    expect(layout.trim()).toBe(withoutLabelVariable.trim());
  });

  it('switches a stored old default layout to attraccess.com', async () => {
    const current = (await stored()) as string;
    await store(current.replaceAll('attraccess.com', 'attraccess.org'));

    await run();

    expect(await stored()).toBe(current);
  });

  it('switches the old default of the SQLite-era layout migration, with CRLF line endings kept', async () => {
    // The layout 1782200000000-email-layout stored: grey #9CA3AF footer instead of #536369.
    const source1782 = readFileSync(join(__dirname, '../../migrations/1782200000000-email-layout.ts'), 'utf8');
    const original = /const DEFAULT_GLOBAL_LAYOUT = `([^`]*)`;/.exec(source1782)?.[1] as string;
    expect(original).toContain('attraccess.org');
    await store(original.replaceAll('\n', '\r\n'));

    await run();

    const result = (await stored()) as string;
    expect(result).not.toContain('attraccess.org');
    expect(result).toBe(original.replaceAll('attraccess.org', 'attraccess.com').replaceAll('\n', '\r\n'));
  });

  it('keeps a layout an administrator customised', async () => {
    const custom = ((await stored()) as string)
      .replaceAll('attraccess.com', 'attraccess.org')
      .replace('Helvetica', 'Arial');
    await store(custom);

    await run();

    expect(await stored()).toBe(custom);
  });

  it('does nothing when no layout is stored', async () => {
    await source.query(`DELETE FROM "setting" WHERE "parent" = 'email_layout' AND "key" = 'body'`);

    await run();

    expect(await stored()).toBeUndefined();
  });
});
