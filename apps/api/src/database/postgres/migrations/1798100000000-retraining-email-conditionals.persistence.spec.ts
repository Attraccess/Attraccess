import { EmailTemplateType } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { readDefaultTemplateBody } from '../../../email-template/email-defaults';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { keepLooseTags, RetrainingEmailConditionals1798100000000 } from './1798100000000-retraining-email-conditionals';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);
// The migration compiles the repaired body; the suite-wide MJML mock would keep what MJML drops.
jest.mock('mjml', () => jest.requireActual('mjml/lib/index.js'));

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

  it('repairs a body of which a part is commented out', async () => {
    const stock = await body();
    const start = stock.indexOf('{{#if retraining.isAge}}');
    const end = stock.indexOf('{{#if retraining.blocksAccess}}');
    await store(`${stock.slice(0, start)}<!-- ${stock.slice(start, end)} -->${stock.slice(end)}`);
    await up();
    expect(await body()).toContain('<mj-raw>{{#if retraining.blocksAccess}}</mj-raw>');
  });

  it.each([
    ['has no loose tags', '<mj-section><mj-column><mj-text>{{#if a}}x{{/if}}</mj-text></mj-column></mj-section>'],
    // The closing tag sits where it cannot be told apart from text, so wrapping the opening one would break the mail.
    [
      'would no longer compile',
      '<mj-section><mj-column>{{#if a}}<mj-text>x</mj-text>note{{/if}}</mj-column></mj-section>',
    ],
    [
      'would lose its {{else}}',
      '<mj-section><mj-column>{{#if a}}<mj-text>x</mj-text>{{else}}note<mj-text>y</mj-text>{{/if}}</mj-column></mj-section>',
    ],
    [
      'uses a helper that sending does not know',
      `<mj-section><mj-column>{{#eq a 'b'}}<mj-text>x</mj-text>{{/eq}}</mj-column></mj-section>`,
    ],
    [
      'has a condition that fails when it runs',
      '<mj-section><mj-column>{{#if resource.name}}{{#if a b}}<mj-text>x</mj-text>{{/if}}{{/if}}</mj-column></mj-section>',
    ],
    [
      'was repaired by hand',
      '<mj-section><mj-column><mj-raw><!-- c -->{{#if a}}</mj-raw><mj-text>x</mj-text><mj-raw>{{/if}}</mj-raw></mj-column></mj-section>',
    ],
  ])('leaves a body that %s alone', async (_why, value) => {
    await store(value);
    await up();
    expect(await body()).toBe(value);
  });

  it.each([
    ['at the start of a body', '', '{{#unless a}}', '\n<mj-section/>'],
    ['at the end of a body', '<mj-section/>\n', '{{/unless}}', ''],
    ['after the opening of a column', '<mj-column>', '{{#if a}}', '<mj-text>x</mj-text>'],
    ['after an opening with attributes', '<mj-section padding="0">\n', '{{#if a}}', '\n<mj-column>'],
    ['with whitespace control', '</mj-text>', '{{~#if a}}', '<mj-text>'],
    ['with spaces', '</mj-text>', '{{ else }}', '<mj-text>'],
    ['next to a comment', '</mj-text>\n', '{{!-- otherwise --}} {{else}}', '\n<mj-text>'],
  ])('wraps tags %s', (_where, before, tags, after) => {
    expect(keepLooseTags(before + tags + after)).toBe(`${before}<mj-raw>${tags}</mj-raw>${after}`);
  });
});
