import { createHash } from 'crypto';
import { MigrationInterface, QueryRunner } from 'typeorm';

// SHA-256 (LF line endings) of the default layouts that linked to attraccess.org: the one the baseline seeded
// and the one 1782200000000-email-layout stored on the SQLite installs that were transferred to PostgreSQL.
const OLD_DEFAULT_LAYOUT_SHA256 = [
  'ceaba872b008f4e9ce3545735f0d594e2cdca6722e3d397e8b14fe40b87854c9',
  '2718caf2fafd1f149396f7d69a436c99209a0673acc291c73fed1c6944663342',
];

/**
 * ATT-1592: the website moved to attraccess.com. A stored layout that is still byte-for-byte one of the old defaults
 * gets its two website links switched; a layout an administrator edited keeps its content.
 */
export class EmailLayoutWebsiteLink1797300000000 implements MigrationInterface {
  name = 'EmailLayoutWebsiteLink1797300000000';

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

    const updated = layout.value
      .replaceAll('href="https://attraccess.org"', 'href="https://attraccess.com"')
      .replaceAll('>attraccess.org</a>', '>attraccess.com</a>');
    // The value read above in the condition makes an administrator edit after the read win.
    await queryRunner.query(`UPDATE "setting" SET "value" = $1 WHERE "parent" = $2 AND "key" = $3 AND "value" = $4`, [
      updated,
      'email_layout',
      'body',
      layout.value,
    ]);
  }

  public async down(): Promise<void> {
    // The old link is not worth restoring; an administrator may have edited the layout since.
  }
}
