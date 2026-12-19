import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'system-alert';

const SUBJECT = '{{alert.title}}';

const BODY = `<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">
  <mj-column>
    <mj-text padding="0 0 12px 0">{{t 'greeting' 'Hello {name},' name=user.displayName}}</mj-text>
    <mj-text padding="0 0 12px 0"><strong>{{alert.title}}</strong></mj-text>
    <mj-text padding="0 0 12px 0">{{alert.body}}</mj-text>
    <mj-raw>{{#if alert.detail}}</mj-raw>
    <mj-text font-size="14px" color="#4B5563" padding="0 0 12px 0">{{t 'detail_label' 'Error: {detail}' detail=alert.detail}}</mj-text>
    <mj-raw>{{/if}}</mj-raw>
    <mj-text font-size="14px" color="#4B5563" padding="0 0 12px 0">
      {{t 'first_seen' 'First seen: {time}' time=alert.firstSeen}}<br/>
      {{t 'occurrences' 'Occurrences: {count}' count=alert.occurrences}}
    </mj-text>
    <mj-raw>{{#if alert.url}}</mj-raw>
    <mj-button href="{{alert.url}}" align="center">{{t 'button' 'Fix it'}}</mj-button>
    <mj-raw>{{/if}}</mj-raw>
    <mj-text font-size="12px" color="#9CA3AF" padding="16px 0 0 0">
      {{t 'footer' 'You received this system alert because you can fix this problem. You get a reminder once a day while the problem lasts. You can turn these emails off under Account → Notifications.'}}
    </mj-text>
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
  'alert.title',
  'alert.body',
  'alert.detail',
  'alert.url',
  'alert.firstSeen',
  'alert.occurrences',
].join(',');

const GERMAN: Array<[string, string]> = [
  ['greeting', 'Hallo {name},'],
  ['detail_label', 'Fehler: {detail}'],
  ['first_seen', 'Zuerst aufgetreten: {time}'],
  ['occurrences', 'Vorkommen: {count}'],
  ['button', 'Jetzt beheben'],
  [
    'footer',
    'Sie erhalten diese Systemwarnung, weil Sie dieses Problem beheben können. Sie erhalten einmal täglich eine Erinnerung, solange das Problem besteht. Sie können diese E-Mails unter Konto → Benachrichtigungen abschalten.',
  ],
];

/**
 * The email of a system alert (ATT-1164): a persistent operational error, sent to the people who can fix it. The
 * title and body come from the sender, in the recipient's language. A template an administrator already stored
 * keeps its content.
 */
export class SystemAlertEmailTemplate1797800000001 implements MigrationInterface {
  name = 'SystemAlertEmailTemplate1797800000001';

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
