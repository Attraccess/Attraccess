import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records that the first-time setup is done (setting `installation.setup_completed`). The application writes it when an
 * account gets a confirmed email address; an instance that already has accounts, of any state, gets it here.
 *
 * Instances upgraded from SQLite already have their accounts here: the import runs earlier, as 1760000000001.
 */
export class InstallationState1798400000000 implements MigrationInterface {
  name = 'InstallationState1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "setting" ("parent", "key", "value")
       SELECT 'installation', 'setup_completed', 'true'
       WHERE EXISTS (SELECT 1 FROM "user")
       ON CONFLICT ("parent", "key") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "setting" WHERE "parent" = 'installation' AND "key" = 'setup_completed'`);
  }
}
