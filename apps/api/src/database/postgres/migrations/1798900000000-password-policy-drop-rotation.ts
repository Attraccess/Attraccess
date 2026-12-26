import { MigrationInterface, QueryRunner } from 'typeorm';

/** Passwords never expired by age: the rotation interval was stored but had no effect, so the setting is gone. */
export class PasswordPolicyDropRotation1798900000000 implements MigrationInterface {
  name = 'PasswordPolicyDropRotation1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "password_policy" DROP COLUMN IF EXISTS "rotationDays"`);
    await queryRunner.query(`ALTER TABLE "password_policy_override" DROP COLUMN IF EXISTS "rotationDays"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The values are gone for good; the columns return with their defaults.
    await queryRunner.query(
      `ALTER TABLE "password_policy" ADD COLUMN IF NOT EXISTS "rotationDays" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`ALTER TABLE "password_policy_override" ADD COLUMN IF NOT EXISTS "rotationDays" integer`);
  }
}
