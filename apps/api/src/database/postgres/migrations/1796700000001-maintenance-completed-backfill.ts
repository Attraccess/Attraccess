import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A maintenance's endTime is now only an estimate: a maintenance stays active until someone finishes it, which sets
 * completedAt. Before, any endTime that had passed counted as finished. Rows finished before completedAt existed and
 * rows whose end has passed would otherwise suddenly block their resource again, so their completedAt becomes their
 * endTime. Rows with an end still ahead stay unfinished: they become active (or upcoming) until finished. Nobody is
 * recorded as having completed the backfilled rows.
 */
export class MaintenanceCompletedBackfill1796700000001 implements MigrationInterface {
  name = 'MaintenanceCompletedBackfill1796700000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "resource_maintenance" SET "completedAt" = "endTime"
       WHERE "completedAt" IS NULL AND "endTime" IS NOT NULL AND "endTime" <= now()`,
    );
  }

  public async down(): Promise<void> {
    // Nothing to undo: the backfilled rows cannot be told apart from rows finished through the API, and under the
    // old rule (a passed endTime ends a maintenance) they read the same with or without completedAt.
  }
}
