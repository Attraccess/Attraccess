import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The CSV export area has its own permission, `resources.reports.export`; billing permissions alone grant nothing there.
 * The built-in Billing Manager role keeps its access to the CSV export, so it gets the permission. It is added even
 * where an admin changed the role's other permissions, and nothing happens when the role does not exist.
 */
export class BillingManagerReportsExport1796600000003 implements MigrationInterface {
  name = 'BillingManagerReportsExport1796600000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "role_permission" ("roleId", "permissionKey")
       SELECT "role"."id", 'resources.reports.export' FROM "role" WHERE "role"."key" = 'billing-manager'
       ON CONFLICT ("roleId", "permissionKey") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permission"
       WHERE "permissionKey" = 'resources.reports.export'
         AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" = 'billing-manager')`,
    );
  }
}
