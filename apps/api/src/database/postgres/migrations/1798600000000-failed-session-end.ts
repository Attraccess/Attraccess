import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ending a session whose device does not answer (ATT-1760): how a machine handles the second failed try, and how many
 * tries of a session failed. Existing machines get the default: end the session and file a maintenance request.
 */
export class FailedSessionEnd1798600000000 implements MigrationInterface {
  name = 'FailedSessionEnd1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "resource" ADD "failedSessionEndAction" character varying NOT NULL DEFAULT 'request-maintenance'`,
    );
    await queryRunner.query(`ALTER TABLE "resource_usage" ADD "failedEndCount" integer NOT NULL DEFAULT 0`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "resource_usage" DROP COLUMN "failedEndCount"`);
    await queryRunner.query(`ALTER TABLE "resource" DROP COLUMN "failedSessionEndAction"`);
  }
}
