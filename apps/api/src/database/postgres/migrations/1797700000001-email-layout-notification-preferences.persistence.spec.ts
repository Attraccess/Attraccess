import { readFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import { readDefaultLayoutBody } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { EmailLayoutNotificationPreferences1797700000001 } from './1797700000001-email-layout-notification-preferences';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

describe('EmailLayoutNotificationPreferences1797700000001 (persistence)', () => {
  let source: DataSource;
  const migration = new EmailLayoutNotificationPreferences1797700000001();
  const run = async () => {
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
    } finally {
      await runner.release();
    }
  };
  const stored = async (): Promise<string> =>
    (await source.query(`SELECT "value" FROM "setting" WHERE "parent" = 'email_layout' AND "key" = 'body'`))[0].value;
  const store = (value: string) =>
    source.query(`UPDATE "setting" SET "value" = $1 WHERE "parent" = 'email_layout' AND "key" = 'body'`, [value]);

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(EmailLayoutNotificationPreferences1797700000001);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('switches the untouched layout of an existing installation to the localised footer link', async () => {
    expect(await stored()).toContain('>Notification preferences</a>');

    await run();

    const layout = await stored();
    expect(layout).not.toContain('>Notification preferences</a>');
    expect(layout).toContain('>{{host.notificationPreferencesLabel}}</a>');
    expect(layout.trim()).toBe(readDefaultLayoutBody().trim());
  });

  it('switches the layout file shipped until now, with CRLF line endings kept', async () => {
    const shipped = readDefaultLayoutBody().replace(
      '>{{host.notificationPreferencesLabel}}</a>',
      '>Notification preferences</a>',
    );
    await store(shipped.replaceAll('\n', '\r\n'));

    await run();

    expect(await stored()).toBe(readDefaultLayoutBody().replaceAll('\n', '\r\n'));
  });

  it('switches the SQLite-era default layout after its website link switch, with CRLF line endings kept', async () => {
    // The layout 1782200000000-email-layout stored, as 1797300000000 left it.
    const source1782 = readFileSync(join(__dirname, '../../migrations/1782200000000-email-layout.ts'), 'utf8');
    const original = (/const DEFAULT_GLOBAL_LAYOUT = `([^`]*)`;/.exec(source1782)?.[1] as string)
      .replaceAll('href="https://attraccess.org"', 'href="https://attraccess.com"')
      .replaceAll('>attraccess.org</a>', '>attraccess.com</a>');
    expect(original).toContain('>Notification preferences</a>');
    await store(original.replaceAll('\n', '\r\n'));

    await run();

    expect(await stored()).toBe(
      original
        .replace('>Notification preferences</a>', '>{{host.notificationPreferencesLabel}}</a>')
        .replaceAll('\n', '\r\n'),
    );
  });

  it('keeps a layout an administrator edited', async () => {
    const edited = `${await stored()}\n<!-- mine -->`;
    await store(edited);

    await run();

    expect(await stored()).toBe(edited);
  });

  it('seeds the same layout on a fresh installation', async () => {
    await closeTestDataSource(source);
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });

    expect((await stored()).trim()).toBe(readDefaultLayoutBody().trim());
  });
});
