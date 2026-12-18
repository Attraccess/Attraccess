import { createHash } from 'crypto';
import { MigrationInterface, QueryRunner } from 'typeorm';

// SHA-256 (LF line endings) of the default layouts with the hard-coded English "Notification preferences" link:
// the one the baseline seeded (after 1797300000000 for older databases) and the layout.mjml file shipped until then.
const OLD_DEFAULT_LAYOUT_SHA256 = [
  'aa026c66465347bf1262f4448c905d0247dc68f10eb872d86acb332bd38cf1de',
  '3c811f1132c06f9f4132e8d34650aeb86a1a48b8a286b7ed5bd0b2acfcc87f66',
];

/**
 * ATT-1524: the footer link of the layout follows the recipient's language ({{host.notificationPreferencesLabel}}).
 * A stored layout that is still byte-for-byte an old default is updated; a layout an administrator edited keeps its
 * English text.
 */
export class EmailLayoutNotificationPreferences1797600000001 implements MigrationInterface {
  name = 'EmailLayoutNotificationPreferences1797600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [layout]: Array<{ value: string }> = await queryRunner.query(
      `SELECT "value" FROM "setting" WHERE "parent" = $1 AND "key" = $2`,
      ['email_layout', 'body'],
    );
    if (!layout) {
      return;
    }

    const hash = createHash('sha256').update(layout.value.replace(/\r\n?/g, '\n')).digest('hex');
    if (!OLD_DEFAULT_LAYOUT_SHA256.includes(hash)) {
      return;
    }

    const updated = layout.value.replace('>Notification preferences</a>', '>{{host.notificationPreferencesLabel}}</a>');
    // The value read above in the condition makes an administrator edit after the read win.
    await queryRunner.query(`UPDATE "setting" SET "value" = $1 WHERE "parent" = $2 AND "key" = $3 AND "value" = $4`, [
      updated,
      'email_layout',
      'body',
      layout.value,
    ]);
  }

  public async down(): Promise<void> {
    // An administrator may have edited the layout since.
  }
}
