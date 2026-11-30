import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Release decision counters per resource, outcome and reason, how a usage session ended, and an index for the newest
 * ended session of a resource that skips door actions (ATT-1445).
 */
export class ReleaseDecisions1796600000000 implements MigrationInterface {
  name = 'ReleaseDecisions1796600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "resource_usage" ADD "endReason" character varying`);
    await queryRunner.query(
      `CREATE TABLE "release_decision_counter" ("resourceId" integer NOT NULL, "outcome" character varying NOT NULL, "reason" character varying NOT NULL, "count" bigint NOT NULL DEFAULT '0', "lastAt" TIMESTAMP WITH TIME ZONE NOT NULL, "lastUserId" integer, CONSTRAINT "PK_a8f57e4ff348cdf0d85005e3204" PRIMARY KEY ("resourceId", "outcome", "reason"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "release_decision_counter" ADD CONSTRAINT "FK_ebffb79030626905ff32385f04a" FOREIGN KEY ("resourceId") REFERENCES "resource"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "release_decision_counter" ADD CONSTRAINT "FK_2b9d1a228ba32eaa8b2e3e6a96f" FOREIGN KEY ("lastUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_usage_ended_sessions" ON "resource_usage" ("resourceId", "endTime", "id") WHERE "usageAction" = 'usage' AND "endTime" IS NOT NULL AND "lifecyclePending" = false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_resource_usage_ended_sessions"`);
    await queryRunner.query(`DROP TABLE "release_decision_counter"`);
    await queryRunner.query(`ALTER TABLE "resource_usage" DROP COLUMN "endReason"`);
  }
}
