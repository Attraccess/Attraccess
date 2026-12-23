import Handlebars from 'handlebars';
import mjml2html from 'mjml';
import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'user-retraining-required';

/**
 * A run of Handlebars block tags that stands between two MJML elements: after a closed element, a comment or the
 * opening of a container, and before the next element. Tags inside the content of an element (mj-text, mj-raw) do not
 * match.
 */
const LOOSE_TAGS =
  /(^|<\/mj-[\w-]+>|<mj-[\w-]+(?:\s[^<>]*)?\/>|<mj-(?:body|section|column|wrapper|group|hero)(?:\s[^<>]*)?>|-->)(\s*)((?:\{\{~?\s*(?:[#/^]|else\b)[^{}]*\}\}\s*)*\{\{~?\s*(?:[#/^]|else\b)[^{}]*\}\})(?=\s*(?:<\/?mj-|<!--|$))/g;

/**
 * MJML drops text that stands between its elements, and it compiles before Handlebars runs: a `{{#if}}` there is gone
 * and every branch shows. `<mj-raw>` carries the tags through.
 */
export function keepLooseTags(body: string): string {
  return body.replace(LOOSE_TAGS, '$1$2<mj-raw>$3</mj-raw>');
}

/** Whether the body, compiled like an e-mail (MJML first), is still a template Handlebars accepts. */
async function compiles(body: string): Promise<boolean> {
  try {
    const { html } = await mjml2html(`<mjml><mj-body>${body}</mj-body></mjml>`);
    Handlebars.parse(html);
    return true;
  } catch {
    return false;
  }
}

/**
 * ATT-1806: the retraining e-mail always said "blocked" and gave all three reasons. The stored template, edited by an
 * administrator or not, only gets its loose tags wrapped; its text stays. A body that would not compile afterwards
 * stays as it is.
 */
export class RetrainingEmailConditionals1798100000000 implements MigrationInterface {
  name = 'RetrainingEmailConditionals1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [template]: Array<{ body: string }> = await queryRunner.query(
      `SELECT "body" FROM "email_templates" WHERE "type" = $1`,
      [TYPE],
    );
    if (!template) {
      return;
    }

    const body = keepLooseTags(template.body);
    if (body === template.body || !(await compiles(body))) {
      return;
    }
    // The value read above in the condition makes an administrator edit after the read win.
    await queryRunner.query(`UPDATE "email_templates" SET "body" = $1 WHERE "type" = $2 AND "body" = $3`, [
      body,
      TYPE,
      template.body,
    ]);
  }

  public async down(): Promise<void> {
    // The wrapped tags work with the previous version too.
  }
}
