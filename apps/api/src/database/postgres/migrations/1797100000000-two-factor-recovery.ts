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
        `CONSTRAINT "FK_da677459afe3a2dfc74ec34c6b8" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_050dfa723fcb8d4ba67e888167" ON "two_factor_recovery_code" ("userId", "codeHash")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_admin_code" (` +
        `"id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "codeHash" character varying(64) NOT NULL, ` +
        `"issuerId" integer, "issuedAt" timestamptz NOT NULL, "expiresAt" timestamptz NOT NULL, "consumedAt" timestamptz, ` +
        `CONSTRAINT "FK_c1689c804e8edfc6a4deecf3700" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_bdcdb774071b6bbbf945eafd11" ON "two_factor_admin_code" ("userId", "codeHash")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_recovery_request" (` +
        `"id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "requesterId" integer NOT NULL, ` +
        `"method" character varying(16) NOT NULL, "reason" character varying(500) NOT NULL, ` +
        `"readerId" integer, "cardId" integer, "status" character varying(16) NOT NULL, ` +
        `"createdAt" timestamptz NOT NULL DEFAULT now(), "expiresAt" timestamptz NOT NULL, "deciderId" integer, ` +
        `"decisionNote" character varying(500), "decidedAt" timestamptz, "approvalExpiresAt" timestamptz, ` +
        `CONSTRAINT "FK_4aca67024e932460c642454d22f" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_7d7961a807cb2a271d0fb1ec97" ON "two_factor_recovery_request" ("userId", "status")`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_user_state" (` +
        `"userId" integer PRIMARY KEY, "passwordResetByEmailAt" timestamptz, "passwordSetByAdminAt" timestamptz, ` +
        `"adminCodeIssuedAt" timestamptz, "recoveryPending" boolean NOT NULL DEFAULT false, ` +
        `CONSTRAINT "FK_b77ef7f9f5381ec6b94b798053e" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );

    await queryRunner.query(
      `CREATE TABLE "two_factor_identity_check" (` +
        `"id" uuid PRIMARY KEY, "adminId" integer NOT NULL, "userId" integer NOT NULL, "readerId" integer NOT NULL, ` +
        `"status" character varying(8) NOT NULL, "armedAt" timestamptz NOT NULL, "armedUntil" timestamptz NOT NULL, ` +
        `"passedAt" timestamptz, "cardId" integer, ` +
        `CONSTRAINT "FK_d7e3321ad2632c4672db115218d" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_36330e09185776d06e805e2ede" ON "two_factor_identity_check" ("readerId", "status")`,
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
