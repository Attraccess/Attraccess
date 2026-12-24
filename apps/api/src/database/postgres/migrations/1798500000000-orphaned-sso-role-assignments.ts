import { MigrationInterface, QueryRunner } from 'typeorm';

/** SSO-sourced assignments whose provider no longer exists. */
const ORPHANED = `ur."source" = 'sso' AND NOT EXISTS (
  SELECT 1 FROM "sso_provider" p
  WHERE p."id" = ur."ssoProviderId" AND LOWER(p."type"::text) = LOWER(ur."ssoProviderType")
)`;

/**
 * Deleting an SSO provider used to leave its role assignments behind, and nobody could remove them (ATT-1641). They
 * become manual assignments, so nobody loses access; one whose user holds the role manually anyway is dropped.
 */
export class OrphanedSsoRoleAssignments1798500000000 implements MigrationInterface {
  name = 'OrphanedSsoRoleAssignments1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "user_role" AS ur WHERE ${ORPHANED} AND EXISTS (
      SELECT 1 FROM "user_role" m WHERE m."userId" = ur."userId" AND m."roleId" = ur."roleId" AND m."source" = 'manual'
    )`);
    await queryRunner.query(`UPDATE "user_role" AS ur
      SET "source" = 'manual', "ssoProviderType" = NULL, "ssoProviderId" = NULL, "externalValue" = NULL,
          "updatedAt" = now()
      WHERE ${ORPHANED}`);
  }

  public async down(): Promise<void> {
    // nothing to undo: converted assignments cannot be told apart from manual ones
  }
}
