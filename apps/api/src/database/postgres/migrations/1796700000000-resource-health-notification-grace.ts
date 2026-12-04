import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How long a health problem must last before maintainers are notified, per resource. Every existing resource
 * gets the default of 60 seconds with the upgrade.
 */
export class ResourceHealthNotificationGrace1796700000000 implements MigrationInterface {
  name = 'ResourceHealthNotificationGrace1796700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "resource" ADD "healthNotificationGracePeriodSeconds" integer NOT NULL DEFAULT 60`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "resource" DROP COLUMN "healthNotificationGracePeriodSeconds"`);
  }
}
