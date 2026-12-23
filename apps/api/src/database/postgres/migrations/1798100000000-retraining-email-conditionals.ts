import { Logger } from '@nestjs/common';
import Handlebars from 'handlebars';
import mjml2html from 'mjml';
import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'user-retraining-required';

/** A Handlebars block tag, `{{else}}` or comment. */
const TAG = String.raw`\{\{~?\s*(?:[#/^!]|else\b)[^{}]*\}\}`;
const AFTER_ELEMENT = String.raw`^|</mj-[\w-]+>|<mj-[\w-]+(?:\s[^<>]*)?/>|-->`;
const AFTER_CONTAINER_OPENING = String.raw`<mj-(?:body|section|column|wrapper|group|hero)(?:\s[^<>]*)?>`;
const BEFORE_ELEMENT = String.raw`\s*(?:</?mj-|<!--|$)`;
/** A run of tags between two MJML elements. Tags inside the content of an element (mj-text, mj-raw) do not match. */
const LOOSE_TAGS = new RegExp(
  `(${AFTER_ELEMENT}|${AFTER_CONTAINER_OPENING})(\\s*)(${TAG}(?:\\s*${TAG})*)(?=${BEFORE_ELEMENT})`,
  'g',
);

/**
 * MJML drops text that stands between its elements, and it compiles before Handlebars runs: a `{{#if}}` there is gone
 * and every branch shows. `<mj-raw>` carries the tags through.
 */
export function keepLooseTags(body: string): string {
  return body.replace(LOOSE_TAGS, '$1$2<mj-raw>$3</mj-raw>');
}

const withoutHtmlComments = (html: string): string =>
  html
    .split('-->')
    .map((part) => part.split('<!--')[0])
    .join('');

/** What sending passes in: every value set, and the least a recipient can have. */
const RECIPIENTS = [
  { username: 'x', firstName: 'x', lastName: 'x', displayName: 'x', email: 'x', id: 1 },
  { username: 'x', firstName: null, lastName: null, displayName: 'x', email: 'x', id: 1 },
];
const CONTEXT = {
  host: {
    frontend: 'x',
    backend: 'x',
    notificationPreferencesUrl: 'x',
    notificationPreferencesLabel: 'x',
    logoUrl: 'x',
  },
  url: 'x',
  resource: { id: 1, name: 'x', url: 'x' },
};

const countBlockTags = (text: string): number => text.match(/\{\{~?\s*(?:[#/^]|else\b)/g)?.length ?? 0;

/**
 * Whether the repaired body works as an e-mail: MJML keeps every block tag (one lost `{{else}}` would hide a branch
 * for good), and Handlebars renders it in every case with the one helper that sending registers.
 */
async function works(body: string): Promise<boolean> {
  try {
    const { html, errors } = await mjml2html(`<mjml><mj-body>${body}</mj-body></mjml>`);
    // A wrapped tag inside an element that was raw already leaves its <mj-raw> in the mail.
    if (
      errors.length > 0 ||
      withoutHtmlComments(html).includes('<mj-raw') ||
      countBlockTags(html) !== countBlockTags(body)
    ) {
      return false;
    }
    const render = Handlebars.compile(html, { knownHelpers: { t: true }, knownHelpersOnly: true });
    for (const user of RECIPIENTS) {
      for (const reason of ['isAge', 'isInactivity', 'neither']) {
        for (const blocksAccess of [true, false]) {
          const context = { ...CONTEXT, user, retraining: { [reason]: true, blocksAccess } };
          render(context, { helpers: { t: () => '' } });
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * ATT-1806: the retraining e-mail always said "blocked" and gave all three reasons. The stored template, edited by an
 * administrator or not, only gets its loose tags wrapped; its text stays. A body that would not work afterwards stays
 * as it is.
 */
export class RetrainingEmailConditionals1798100000000 implements MigrationInterface {
  name = 'RetrainingEmailConditionals1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const logger = new Logger('RetrainingEmailConditionals');
    const [template]: Array<{ body: string }> = await queryRunner.query(
      `SELECT "body" FROM "email_templates" WHERE "type" = $1`,
      [TYPE],
    );
    if (!template) {
      return;
    }

    const body = keepLooseTags(template.body);
    if (body === template.body) {
      return;
    }
    if (!(await works(body))) {
      logger.warn(
        `The e-mail template "${TYPE}" could not be repaired and stays as it is. Its conditions may have no effect, so that everyone gets every sentence. Check the template, or use "Reset to Default".`,
      );
      return;
    }
    // The value read above in the condition makes an administrator edit after the read win.
    await queryRunner.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2 AND "body" = $3`, [
      body,
      TYPE,
      template.body,
    ]);
    logger.log(
      `The conditions in the e-mail template "${TYPE}" now take effect. If you edited it, check that your own sentences are not inside a condition.`,
    );
  }

  public async down(): Promise<void> {
    // The wrapped tags work with the previous version too.
  }
}
