import { MigrationInterface, QueryRunner } from 'typeorm';

const PERMISSION = 'users.two-factor.reset';

/**
 * Admin recovery of a user's two-factor sign-in (ATT-1471): the `users.two-factor.reset` permission (granted to the
 * administrator role), the tables of self-service recovery codes, admin-issued codes, approval requests, card-tap
 * identity checks and the per-user recovery bookkeeping, and the column of a not yet confirmed new authenticator app.
 *
 * Going down drops all of it. Users whose authenticator app was replaced keep the replacement.
 */
export class TwoFactorRecovery1797100000000 implements MigrationInterface {
  name = 'TwoFactorRecovery1797100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "permission" ("key", "label", "description", "category") ` +
        `VALUES ($1, $2, $3, 'users') ON CONFLICT ("key") DO NOTHING`,
      [
        PERMISSION,
        'Recover Two-Factor Sign-In',
        'Allows issuing a recovery code to a user who lost their authenticator app, and approving such requests',
      ],
    );
    await queryRunner.query(
      `INSERT INTO "role_permission" ("roleId", "permissionKey") ` +
        `SELECT "id", $1 FROM "role" WHERE "key" = 'administrator' ON CONFLICT ("roleId", "permissionKey") DO NOTHING`,
      [PERMISSION],
    );

    await queryRunner.query(`ALTER TABLE "authentication_detail" ADD "totpPendingSecret" text`);

    await queryRunner.query(
      `CREATE TABLE "two_factor_recovery_code" (` +
        `"id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "codeHash" character varying(64) NOT NULL, ` +
        `"usedAt" timestamptz, "createdAt" timestamptz NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "FK_two_factor_recovery_code_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_two_factor_recovery_code_user_hash" ON "two_factor_recovery_code" ("userId", "codeHash")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_admin_code" (` +
        `"id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "codeHash" character varying(64) NOT NULL, ` +
        `"issuerId" integer, "issuedAt" timestamptz NOT NULL, "expiresAt" timestamptz NOT NULL, "consumedAt" timestamptz, ` +
        `CONSTRAINT "FK_two_factor_admin_code_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_two_factor_admin_code_user_hash" ON "two_factor_admin_code" ("userId", "codeHash")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_recovery_request" (` +
        `"id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "requesterId" integer NOT NULL, ` +
        `"method" character varying(16) NOT NULL, "reason" character varying(500) NOT NULL, ` +
        `"readerId" integer, "cardId" integer, "status" character varying(16) NOT NULL, ` +
        `"createdAt" timestamptz NOT NULL DEFAULT now(), "expiresAt" timestamptz NOT NULL, "deciderId" integer, ` +
        `"decisionNote" character varying(500), "decidedAt" timestamptz, "approvalExpiresAt" timestamptz, ` +
        `CONSTRAINT "FK_two_factor_recovery_request_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_two_factor_recovery_request_user_status" ON "two_factor_recovery_request" ("userId", "status")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_user_state" (` +
        `"userId" integer PRIMARY KEY, "passwordResetByEmailAt" timestamptz, "passwordSetByAdminAt" timestamptz, ` +
        `"adminCodeIssuedAt" timestamptz, "recoveryPending" boolean NOT NULL DEFAULT false, ` +
        `CONSTRAINT "FK_two_factor_user_state_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_identity_check" (` +
        `"id" uuid PRIMARY KEY, "adminId" integer NOT NULL, "userId" integer NOT NULL, "readerId" integer NOT NULL, ` +
        `"status" character varying(8) NOT NULL, "armedAt" timestamptz NOT NULL, "armedUntil" timestamptz NOT NULL, ` +
        `"passedAt" timestamptz, "cardId" integer, ` +
        `CONSTRAINT "FK_two_factor_identity_check_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_two_factor_identity_check_reader_status" ON "two_factor_identity_check" ("readerId", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'two_factor_identity_check',
      'two_factor_user_state',
      'two_factor_recovery_request',
      'two_factor_admin_code',
      'two_factor_recovery_code',
    ]) {
      await queryRunner.query(`DROP TABLE "${table}"`);
    }
    await queryRunner.query(`ALTER TABLE "authentication_detail" DROP COLUMN "totpPendingSecret"`);
    await queryRunner.query(`DELETE FROM "role_permission" WHERE "permissionKey" = $1`, [PERMISSION]);
    await queryRunner.query(`DELETE FROM "permission" WHERE "key" = $1`, [PERMISSION]);
  }
}
