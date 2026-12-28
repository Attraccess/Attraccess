import { MigrationInterface, QueryRunner } from 'typeorm';

/** Whether an OIDC provider may link existing accounts by verified email. Off for every existing provider. */
export class SsoEmailLinking1796950000000 implements MigrationInterface {
  name = 'SsoEmailLinking1796950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sso_provider_oidc_configuration" ADD COLUMN IF NOT EXISTS "emailLinking" text NOT NULL DEFAULT 'off'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sso_provider_oidc_configuration" DROP COLUMN IF EXISTS "emailLinking"`);
  }
}
