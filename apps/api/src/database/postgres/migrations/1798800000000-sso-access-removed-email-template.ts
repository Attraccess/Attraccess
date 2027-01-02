import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'sso-access-removed';

const SUBJECT = '{{t "subject" "Set a password for your account"}}';

const BODY = `<mj-section background-color="#FFFFFF" padding="32px 20px 24px 20px">
  <mj-column>
    <mj-text padding="0 0 12px 0">{{t 'greeting' 'Hello {name},' name=user.displayName}}</mj-text>
    <mj-text padding="0 0 24px 0">
      {{t 'body' 'Sign-in with your organization account was removed from your account. Set a password to keep signing in.'}}
    </mj-text>
    <mj-button href="{{url}}" align="center">{{t 'button' 'Set password'}}</mj-button>
    <mj-text font-size="13px" color="#6B7280" padding="20px 0 0 0">
      {{t 'copy_link' 'Or copy this link into your browser:<br /><a href="{url}">{url}</a>' url=url}}
    </mj-text>
    <mj-text font-size="13px" color="#9CA3AF" padding="16px 0 0 0">
      {{t 'footer' 'This link is valid for 24 hours. After that, use "Forgot password?" on the sign-in page to get a new one.'}}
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
  'url',
].join(',');

const GERMAN: Array<[string, string]> = [
  ['greeting', 'Hallo {name},'],
  [
    'body',
    'Die Anmeldung mit Ihrem Organisationskonto wurde von Ihrem Konto entfernt. Legen Sie ein Passwort fest, um sich weiterhin anmelden zu können.',
  ],
  ['button', 'Passwort festlegen'],
  ['copy_link', 'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>'],
  [
    'footer',
    'Dieser Link ist 24 Stunden gültig. Danach erhalten Sie über „Passwort vergessen?“ auf der Anmeldeseite einen neuen.',
  ],
  ['subject', 'Legen Sie ein Passwort für Ihr Konto fest'],
];

/** The email to users whose SSO sign-in was removed (ATT-1852). A template that is already stored keeps its content. */
export class SsoAccessRemovedEmailTemplate1798800000000 implements MigrationInterface {
  name = 'SsoAccessRemovedEmailTemplate1798800000000';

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
