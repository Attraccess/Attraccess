import { EmailTemplateType } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { readDefaultTemplateBody, SHIPPED_TRANSLATIONS } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { SplitReceiptEmail1797500000000 } from './1797500000000-split-receipt-email';
import { postgresMigrations } from './index';
import { PREVIOUS_DEFAULT_BODIES } from './user-names-email-defaults';

jest.setTimeout(120_000);

const TYPE = EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY;
const NEW_KEYS = ['body_part', 'body_part_no_project', 'part_end_label'];
const NEW_VARIABLES = ['usage.continues', 'usage.hasProject', 'usage.projectName'];

describe('SplitReceiptEmail1797500000000 (persistence)', () => {
  let source: DataSource;
  const migration = new SplitReceiptEmail1797500000000();
  const up = async () => {
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
    } finally {
      await runner.release();
    }
  };
  const template = async (): Promise<{ body: string; variables: string }> =>
    (await source.query(`SELECT "body", "variables" FROM "email_templates" WHERE "type" = $1`, [TYPE]))[0];
  const german = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      (
        await source.query(
          `SELECT "key", "value" FROM "email_template_translations" WHERE "templateType" = $1 AND "locale" = 'de'`,
          [TYPE],
        )
      ).map((row: { key: string; value: string }) => [row.key, row.value]),
    );

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(SplitReceiptEmail1797500000000);
    // A fresh install before this migration: the baseline seed after the display-name refresh.
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('replaces the stock body of a fresh install and adds the variables and German texts', async () => {
    const before = await template();
    expect(before.body).not.toContain('body_part');

    await up();

    const after = await template();
    expect(after.body).toBe(readDefaultTemplateBody(TYPE));
    expect(after.body).toContain('body_part_no_project');
    for (const variable of NEW_VARIABLES) expect(after.variables.split(',')).toContain(variable);
    expect(after.variables.startsWith(before.variables)).toBe(true);
    // The frozen German texts are the shipped ones.
    const texts = await german();
    const shipped = SHIPPED_TRANSLATIONS.filter(
      (row) => row.templateType === TYPE && row.locale === 'de' && NEW_KEYS.includes(row.key),
    );
    expect(shipped).toHaveLength(NEW_KEYS.length);
    for (const row of shipped) expect(texts[row.key]).toBe(row.value);
  });

  it('recognises a stock body that was stored with CRLF line endings', async () => {
    const stock = (await template()).body;
    await source.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2`, [
      stock.replace(/\n/g, '\r\n'),
      TYPE,
    ]);

    await up();

    expect((await template()).body).toBe(readDefaultTemplateBody(TYPE));
  });

  it('recognises the baseline seed that the display-name migration left alone', async () => {
    // PostgresUserNames compares untrimmed bodies, so a seed body with a trailing newline keeps the username greeting.
    await source.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2`, [
      `${PREVIOUS_DEFAULT_BODIES[TYPE]}\n`,
      TYPE,
    ]);

    await up();

    expect((await template()).body).toBe(readDefaultTemplateBody(TYPE));
  });

  it('keeps an edited body byte for byte but still adds the variables and German texts', async () => {
    const edited = '<mj-text>Mine {{t "body" "Your session on {resource} has ended" resource=resource.name}}</mj-text>';
    await source.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2`, [edited, TYPE]);

    await up();

    const after = await template();
    expect(after.body).toBe(edited);
    for (const variable of NEW_VARIABLES) expect(after.variables.split(',')).toContain(variable);
    expect(Object.keys(await german())).toEqual(expect.arrayContaining(NEW_KEYS));
  });

  it('never changes an existing German text', async () => {
    await source.query(
      `INSERT INTO "email_template_translations" ("templateType", "key", "locale", "value") VALUES ($1, 'body_part', 'de', 'Meins')`,
      [TYPE],
    );
    const bodyText = (await german()).body;

    await up();

    const texts = await german();
    expect(texts.body_part).toBe('Meins');
    expect(texts.body).toBe(bodyText);
    expect(texts.part_end_label).toBeTruthy();
  });

  it('does nothing more when it runs again', async () => {
    await up();
    const once = { template: await template(), german: await german() };

    await up();

    expect({ template: await template(), german: await german() }).toEqual(once);
    expect((await template()).variables.split(',').filter((v) => v === 'usage.continues')).toHaveLength(1);
  });
});
