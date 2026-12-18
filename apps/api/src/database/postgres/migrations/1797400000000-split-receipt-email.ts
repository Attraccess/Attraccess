import { createHash } from 'node:crypto';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { EmailTemplateType } from '@attraccess/application-models';
import { readDefaultTemplateBody, SHIPPED_TRANSLATIONS } from '../../../email-template/email-defaults';

const TYPE = EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY;

/** What the template context carries from now on, listed in the editor next to the existing variables. */
const NEW_VARIABLES = ['usage.continues', 'usage.hasProject', 'usage.projectName'];

const NEW_KEYS = ['body_part', 'body_part_no_project', 'part_end_label'];

// SHA-256 (LF line endings, trimmed) of the receipt bodies this product shipped and no administrator edited:
//  - d320f641…: the baseline seed (what the released SQLite track ended with before ATT-1385),
//  - 4a5bf66a…: that seed after PostgresUserNames1796000000000, the end state of a fresh PostgreSQL install,
//  - 356ae0f1…: the last default of the SQLite track (shared machines), which the transfer imports as it is,
//  - 1778130a…: the same with the display name in the greeting, the shipped file until this change.
const SHIPPED_BODY_SHA256 = [
  'd320f6411f7fd625e47d116de40934498d9b40fa9e69dd5767113ba516e7c29a',
  '4a5bf66a0b1aa6e86a2968ba9bbc98bff006cdab1643c5a761fcd4c70d700109',
  '356ae0f19608eba6b1dd5dc947d55e0cb24a27d04f96362a5b9db33b323c6921',
  '1778130a1662675f22bdab0cd63e67669a1d1e4c8aedccc89958aeffa4974bf6',
];

/**
 * ATT-1456: the receipt of a part charged at a project switch says so and that the session continues. A stored body
 * that is still a shipped default gets the new wording; a body an administrator edited keeps its content. Every
 * install gets the new German texts and the new variables, so an edited body can adopt them.
 */
export class SplitReceiptEmail1797400000000 implements MigrationInterface {
  name = 'SplitReceiptEmail1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [template]: Array<{ body: string; variables: string }> = await queryRunner.query(
      `SELECT "body", "variables" FROM "email_templates" WHERE "type" = $1`,
      [TYPE],
    );
    if (!template) {
      return;
    }

    const hash = createHash('sha256').update(template.body.replace(/\r\n?/g, '\n').trim()).digest('hex');
    const body = SHIPPED_BODY_SHA256.includes(hash) ? readDefaultTemplateBody(TYPE) : template.body;
    const variables = [...new Set([...(template.variables ?? '').split(','), ...NEW_VARIABLES])]
      .filter(Boolean)
      .join(',');
    if (body !== template.body || variables !== template.variables) {
      // The values read above in the condition make an administrator edit after the read win.
      await queryRunner.query(
        `UPDATE "email_templates" SET "body" = $1, "variables" = $2 WHERE "type" = $3 AND "body" = $4 AND "variables" = $5`,
        [body, variables, TYPE, template.body, template.variables],
      );
    }

    for (const row of SHIPPED_TRANSLATIONS.filter(
      (shipped) => shipped.templateType === TYPE && shipped.locale === 'de' && NEW_KEYS.includes(shipped.key),
    )) {
      await queryRunner.query(
        `INSERT INTO "email_template_translations" ("templateType", "key", "locale", "value") VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [TYPE, row.key, row.locale, row.value],
      );
    }
  }

  public async down(): Promise<void> {
    // The old wording is not worth restoring; an administrator may have edited the template since.
  }
}
