import { EmailTemplateType } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { readDefaultTemplateBody } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { keepLooseTags, RetrainingEmailConditionals1798100000000 } from './1798100000000-retraining-email-conditionals';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);
// The migration compiles the repaired body; the suite-wide MJML mock would keep what MJML drops.
jest.mock('mjml', () => jest.requireActual('../../../../../../node_modules/mjml/lib/index.js'));

const TYPE = EmailTemplateType.USER_RETRAINING_REQUIRED;

describe('RetrainingEmailConditionals1798100000000 (persistence)', () => {
  let source: DataSource;
  const up = async () => {
    const runner = source.createQueryRunner();
    try {
      await new RetrainingEmailConditionals1798100000000().up(runner);
    } finally {
      await runner.release();
    }
  };
  const body = async (): Promise<string> =>
    (await source.query(`SELECT "body" FROM "email_templates" WHERE "type" = $1`, [TYPE]))[0].body;
  const store = (value: string) =>
    source.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2`, [value, TYPE]);

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(RetrainingEmailConditionals1798100000000);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('turns the stock body into the shipped template, and leaves it at that', async () => {
    await up();
    expect(await body()).toBe(readDefaultTemplateBody(TYPE));
    await up();
    expect(await body()).toBe(readDefaultTemplateBody(TYPE));
  });

  it('keeps every word of an edited body and wraps only its loose tags', async () => {
    const edited = (await body())
      .replace('is due for renewal', 'needs a refresher')
      .replace(
        '<mj-button',
        '<!-- ours --> {{#if user.firstName}}<mj-text>Hi {{#if x}}there{{/if}}</mj-text>{{/if}}\n<mj-button',
      )
      .replace(/\n/g, '\r\n');
    await store(edited);

    await up();

    const after = await body();
    expect(after).toContain('<mj-raw>{{#if user.firstName}}</mj-raw><mj-text>Hi {{#if x}}there{{/if}}</mj-text>');
    expect(after).toContain('{{#if retraining.blocksAccess}}</mj-raw>');
    expect(after.replace(/<\/?mj-raw>/g, '')).toBe(edited);
  });

  it.each([
    ['has no loose tags', '<mj-section><mj-column><mj-text>{{#if a}}x{{/if}}</mj-text></mj-column></mj-section>'],
    // The closing tag sits where it cannot be told apart from text, so wrapping the opening one would break the mail.
    [
      'would no longer compile',
      '<mj-section><mj-column>{{#if a}}<mj-text>x</mj-text>note{{/if}}</mj-column></mj-section>',
    ],
  ])('leaves a body that %s alone', async (_why, value) => {
    await store(value);
    await up();
    expect(await body()).toBe(value);
  });

  it('wraps tags at the start and the end of a body', () => {
    expect(keepLooseTags('{{#unless a}}\n<mj-section/>\n{{/unless}}')).toBe(
      '<mj-raw>{{#unless a}}</mj-raw>\n<mj-section/>\n<mj-raw>{{/unless}}</mj-raw>',
    );
  });
});
