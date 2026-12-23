import { MigrationInterface, QueryRunner } from 'typeorm';

/** Automatic sign-out on the lock screen of a Companion PC, per PC (ATT-1780). Existing PCs keep the 30 seconds. */
export class CompanionAutoLogoff1798100000000 implements MigrationInterface {
  name = 'CompanionAutoLogoff1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "autoLogoffSeconds" integer NOT NULL DEFAULT 30`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "autoLogoffSeconds"`);
  }
}
