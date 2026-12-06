import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flow-scoped variables (ATT-1204). A variable now belongs to a flow (`scope = 'flow'`, `flowId`), next to resource and
 * global ones; deleting a flow deletes its variables. The unique constraint on (scope, resourceId, key) never kept two
 * global rows with one key apart (NULLs are distinct in PostgreSQL), so it becomes three partial unique indexes, one
 * per scope. Duplicate global rows an installation may hold are merged first: the newest row per key wins.
 *
 * Going down deletes the flow-scoped variables, because the old schema has no place for them.
 */
export class FlowVariables1796900000000 implements MigrationInterface {
  name = 'FlowVariables1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "resource_flow_variable" WHERE "id" IN (` +
        `SELECT "id" FROM (SELECT "id", ROW_NUMBER() OVER ` +
        `(PARTITION BY "scope", "resourceId", "key" ORDER BY "updatedAt" DESC, "id" DESC) AS "rank" ` +
        `FROM "resource_flow_variable") AS "ranked" WHERE "rank" > 1)`,
    );
    await queryRunner.query(`ALTER TABLE "resource_flow_variable" ADD "flowId" integer`);
    await queryRunner.query(
      `ALTER TABLE "resource_flow_variable" ADD CONSTRAINT "FK_resource_flow_variable_flow" FOREIGN KEY ("flowId") ` +
        `REFERENCES "flow"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "resource_flow_variable" DROP CONSTRAINT "UQ_resource_flow_variable_scope_resource_key"`,
    );
    await queryRunner.query(
      `ALTER TABLE "resource_flow_variable" ADD CONSTRAINT "CHK_resource_flow_variable_owner" CHECK (` +
        `("scope" = 'global' AND "resourceId" IS NULL AND "flowId" IS NULL) OR ` +
        `("scope" = 'resource' AND "resourceId" IS NOT NULL AND "flowId" IS NULL) OR ` +
        `("scope" = 'flow' AND "resourceId" IS NULL AND "flowId" IS NOT NULL))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_resource_flow_variable_global_key" ON "resource_flow_variable" ("key") ` +
        `WHERE "scope" = 'global'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_resource_flow_variable_resource_key" ON "resource_flow_variable" ("resourceId", "key") ` +
        `WHERE "scope" = 'resource'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_resource_flow_variable_flow_key" ON "resource_flow_variable" ("flowId", "key") ` +
        `WHERE "scope" = 'flow'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "resource_flow_variable" WHERE "scope" = 'flow'`);
    await queryRunner.query(`DROP INDEX "UQ_resource_flow_variable_flow_key"`);
    await queryRunner.query(`DROP INDEX "UQ_resource_flow_variable_resource_key"`);
    await queryRunner.query(`DROP INDEX "UQ_resource_flow_variable_global_key"`);
    await queryRunner.query(`ALTER TABLE "resource_flow_variable" DROP CONSTRAINT "CHK_resource_flow_variable_owner"`);
    await queryRunner.query(
      `ALTER TABLE "resource_flow_variable" ADD CONSTRAINT "UQ_resource_flow_variable_scope_resource_key" ` +
        `UNIQUE ("scope", "resourceId", "key")`,
    );
    await queryRunner.query(`ALTER TABLE "resource_flow_variable" DROP CONSTRAINT "FK_resource_flow_variable_flow"`);
    await queryRunner.query(`ALTER TABLE "resource_flow_variable" DROP COLUMN "flowId"`);
  }
}
