import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Companion for iPad: what a device runs on, whether it can lock itself, and the locks a session start or stop has sent
 * but not settled yet, with the time of the last one that counts. Existing devices are PCs; their platform stays empty until they connect again.
 */
export class CompanionIpad1799000000000 implements MigrationInterface {
  name = 'CompanionIpad1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "platform" text`);
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "canLock" boolean`);
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "lockChangedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "resource_usage_lifecycle_attempt" ADD "companionLocks" jsonb NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "resource_usage_lifecycle_attempt" DROP COLUMN "companionLocks"`);
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "lockChangedAt"`);
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "canLock"`);
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "platform"`);
  }
}
