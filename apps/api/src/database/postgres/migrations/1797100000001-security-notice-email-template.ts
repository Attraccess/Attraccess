import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'security-notice';

const SUBJECT = '{{notice.subject}}';

const BODY = `<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">
  <mj-column>
    <mj-text padding="0 0 12px 0">{{t 'greeting' 'Hello {name},' name=user.displayName}}</mj-text>
    <mj-text padding="0 0 12px 0">{{notice.body}}</mj-text>
    <mj-raw>{{#if notice.url}}</mj-raw>
    <mj-button href="{{notice.url}}" align="center">{{t 'button' 'View Details'}}</mj-button>
    <mj-raw>{{/if}}</mj-raw>
  </mj-column>
</mj-section>`;

const VARIABLES = [
  'user.username',
  'user.firstName',
  'user.lastName',
  'user.displayName',
  'user.email',
  'user.id',
  'host.frontend',
  'host.backend',
  'notice.subject',
  'notice.body',
  'notice.url',
].join(',');

const GERMAN: Array<[string, string]> = [
  ['greeting', 'Hallo {name},'],
  ['button', 'Details ansehen'],
];

/**
 * The email of security notices about an account (ATT-1471): its text comes from the sender, in the recipient's
 * language. A template an administrator already stored keeps its content.
 */
export class SecurityNoticeEmailTemplate1797100000001 implements MigrationInterface {
  name = 'SecurityNoticeEmailTemplate1797100000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "email_templates" ("type", "subject", "body", "variables") VALUES ($1, $2, $3, $4) ON CONFLICT ("type") DO NOTHING`,
      [TYPE, SUBJECT, BODY, VARIABLES],
    );
    for (const [key, value] of GERMAN) {
      await queryRunner.query(
        `INSERT INTO "email_template_translations" ("templateType", "key", "locale", "value") VALUES ($1, $2, 'de', $3) ON CONFLICT DO NOTHING`,
        [TYPE, key, value],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "email_template_translations" WHERE "templateType" = $1`, [TYPE]);
    await queryRunner.query(`DELETE FROM "email_templates" WHERE "type" = $1`, [TYPE]);
  }
}
