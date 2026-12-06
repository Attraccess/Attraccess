import { MigrationInterface, QueryRunner } from 'typeorm';

const OWNER_CHECK = '("resourceId" IS NULL) <> ("flowId" IS NULL)';
const CANVAS_TABLES = ['resource_flow_node', 'resource_flow_edge'] as const;

/**
 * Several named flows per resource (ATT-1204). Resource flows become `flow` rows of the resource scope, owned through
 * `flow.resourceId`, and every node and edge belongs to a flow. A resource's single canvas moves into one enabled flow
 * named "Main flow"; node and edge ids and their `resourceId` copy stay, so behaviour does not change. Resources
 * without nodes or edges get no flow.
 *
 * Going down returns to one canvas per resource: only the oldest flow of each resource is kept (after an upgrade
 * without further changes, that is "Main flow"). Flows created beyond the first are deleted with their nodes, because
 * the old schema has no on/off switch and merging them would run flows that were turned off. A first flow that was
 * turned off runs again after going down.
 */
export class ResourceFlows1796800000000 implements MigrationInterface {
  name = 'ResourceFlows1796800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "flow" ADD "resourceId" integer`);
    for (const table of CANVAS_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "CHK_${table}_owner"`);
    }

    // A resource deleted earlier (soft delete) gets its flow switched off, as a delete does from now on.
    await queryRunner.query(
      `INSERT INTO "flow" ("name", "enabled", "scope", "resourceId") ` +
        `SELECT 'Main flow', "resource"."deletedAt" IS NULL, 'resource', "owners"."resourceId" FROM (` +
        `SELECT "resourceId" FROM "resource_flow_node" WHERE "flowId" IS NULL ` +
        `UNION SELECT "resourceId" FROM "resource_flow_edge" WHERE "flowId" IS NULL` +
        `) AS "owners" JOIN "resource" ON "resource"."id" = "owners"."resourceId" ORDER BY "owners"."resourceId"`,
    );
    for (const table of CANVAS_TABLES) {
      await queryRunner.query(
        `UPDATE "${table}" AS "row" SET "flowId" = "flow"."id" FROM "flow" ` +
          `WHERE "row"."flowId" IS NULL AND "flow"."scope" = 'resource' AND "flow"."resourceId" = "row"."resourceId"`,
      );
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "flowId" SET NOT NULL`);
    }

    await queryRunner.query(
      `ALTER TABLE "flow" ADD CONSTRAINT "CHK_flow_owner" CHECK (` +
        `("scope" = 'resource' AND "resourceId" IS NOT NULL) OR ("scope" = 'global' AND "resourceId" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "flow" ADD CONSTRAINT "FK_flow_resource" FOREIGN KEY ("resourceId") ` +
        `REFERENCES "resource"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_flow_resource" ON "flow" ("resourceId")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Their nodes and edges go with them (cascade).
    await queryRunner.query(
      `DELETE FROM "flow" WHERE "scope" = 'resource' AND "id" NOT IN ` +
        `(SELECT MIN("id") FROM "flow" WHERE "scope" = 'resource' GROUP BY "resourceId")`,
    );
    for (const table of CANVAS_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "flowId" DROP NOT NULL`);
      await queryRunner.query(
        `UPDATE "${table}" SET "flowId" = NULL ` +
          `WHERE "flowId" IN (SELECT "id" FROM "flow" WHERE "scope" = 'resource')`,
      );
      await queryRunner.query(`ALTER TABLE "${table}" ADD CONSTRAINT "CHK_${table}_owner" CHECK (${OWNER_CHECK})`);
    }
    // The rows no longer point at them, so the cascade removes nothing else.
    await queryRunner.query(`DELETE FROM "flow" WHERE "scope" = 'resource'`);
    await queryRunner.query(`DROP INDEX "IDX_flow_resource"`);
    await queryRunner.query(`ALTER TABLE "flow" DROP CONSTRAINT "FK_flow_resource"`);
    await queryRunner.query(`ALTER TABLE "flow" DROP CONSTRAINT "CHK_flow_owner"`);
    await queryRunner.query(`ALTER TABLE "flow" DROP COLUMN "resourceId"`);
  }
}
