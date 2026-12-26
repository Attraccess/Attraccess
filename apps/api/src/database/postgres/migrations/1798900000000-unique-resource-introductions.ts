import { Logger } from '@nestjs/common';
import { MigrationInterface, QueryRunner } from 'typeorm';

/** The introductions of one person to one resource or group; the lowest id is kept. */
interface DuplicateGroup {
  keptId: number;
  deletedIds: number[];
}

const OWNER_COLUMNS = ['resourceId', 'resourceGroupId'] as const;

/**
 * One introduction per person and resource, and per person and resource group: a unique index for each. Before the
 * indexes exist, duplicates are merged into the one with the lowest id. It gets every history item of the others, so
 * the newest one decides whether the person is introduced; the tutor of the introduction with the newest grant; and
 * the latest retraining marks. Merged ids are logged.
 *
 * `down` drops the indexes only: merged introductions are not split again.
 */
export class UniqueResourceIntroductions1798900000000 implements MigrationInterface {
  name = 'UniqueResourceIntroductions1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // No write (e.g. from an API instance still running the old version) may add a duplicate, or history to one that is
    // being merged, before the indexes exist. Reads go on.
    await queryRunner.query(
      `LOCK TABLE "resource_introduction", "resource_introduction_history_item" IN SHARE ROW EXCLUSIVE MODE`,
    );
    const merged: DuplicateGroup[] = [];
    for (const column of OWNER_COLUMNS) {
      const groups: DuplicateGroup[] = await queryRunner.query(
        `SELECT min("id") AS "keptId", (array_agg("id" ORDER BY "id"))[2:] AS "deletedIds"
         FROM "resource_introduction" WHERE "${column}" IS NOT NULL
         GROUP BY "${column}", "receiverUserId" HAVING count(*) > 1 ORDER BY 1`,
      );
      for (const group of groups) await this.merge(queryRunner, group);
      merged.push(...groups);
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_resource_introduction_resource_receiver" ON "resource_introduction" ("resourceId", "receiverUserId") WHERE "resourceId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_resource_introduction_group_receiver" ON "resource_introduction" ("resourceGroupId", "receiverUserId") WHERE "resourceGroupId" IS NOT NULL`,
    );
    if (merged.length) {
      new Logger('UniqueResourceIntroductions').warn(
        `Merged duplicate introductions of the same person: ` +
          merged.map((group) => `${group.keptId} (merged ${group.deletedIds.join(', ')})`).join('; '),
      );
    }
  }

  private async merge(queryRunner: QueryRunner, { keptId, deletedIds }: DuplicateGroup): Promise<void> {
    const ids = [keptId, ...deletedIds];
    const [newestGrant]: { tutorUserId: number | null }[] = await queryRunner.query(
      `SELECT "introduction"."tutorUserId"
       FROM "resource_introduction_history_item" "history"
       JOIN "resource_introduction" "introduction" ON "introduction"."id" = "history"."introductionId"
       WHERE "introduction"."id" = ANY($1::int[]) AND "history"."action" = 'grant'
       ORDER BY "history"."createdAt" DESC, "history"."id" DESC LIMIT 1`,
      [ids],
    );
    if (newestGrant) {
      await queryRunner.query(`UPDATE "resource_introduction" SET "tutorUserId" = $2 WHERE "id" = $1`, [
        keptId,
        newestGrant.tutorUserId,
      ]);
    }
    await queryRunner.query(
      `UPDATE "resource_introduction" SET
         "retrainingNotifiedAt" = "latest"."notifiedAt", "retrainingRequiredAuditedAt" = "latest"."auditedAt"
       FROM (SELECT max("retrainingNotifiedAt") AS "notifiedAt", max("retrainingRequiredAuditedAt") AS "auditedAt"
             FROM "resource_introduction" WHERE "id" = ANY($2::int[])) "latest"
       WHERE "id" = $1`,
      [keptId, ids],
    );
    await queryRunner.query(
      `UPDATE "resource_introduction_history_item" SET "introductionId" = $1 WHERE "introductionId" = ANY($2::int[])`,
      [keptId, deletedIds],
    );
    await queryRunner.query(`DELETE FROM "resource_introduction" WHERE "id" = ANY($1::int[])`, [deletedIds]);
  }

  /** Drops the indexes only: the introductions `up` merged are not split again. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_resource_introduction_group_receiver"`);
    await queryRunner.query(`DROP INDEX "UQ_resource_introduction_resource_receiver"`);
  }
}
