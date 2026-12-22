import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The edit lease of a flow (ATT-1691): while someone edits a flow it is paused until `editLeaseUntil`. The open editor
 * renews the lease; when the renewals stop, the flow runs again by itself. `editLease` names the editor and an armed
 * test, `editTestDraft` holds the unsaved canvas that test runs.
 */
export class FlowEditLease1798000000000 implements MigrationInterface {
  name = 'FlowEditLease1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "flow" ADD "editLeaseUntil" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "flow" ADD "editLease" jsonb`);
    await queryRunner.query(`ALTER TABLE "flow" ADD "editTestDraft" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "flow" DROP COLUMN "editTestDraft"`);
    await queryRunner.query(`ALTER TABLE "flow" DROP COLUMN "editLease"`);
    await queryRunner.query(`ALTER TABLE "flow" DROP COLUMN "editLeaseUntil"`);
  }
}
