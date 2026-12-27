import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What flows set last on a device, and what happens with it after an interruption (ATT-1761). Nothing is filled in for
 * existing devices: a state is remembered from the next time a flow sets it.
 */
export class DeviceDesiredStates1799200000000 implements MigrationInterface {
  name = 'DeviceDesiredStates1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "device_desired_state" ("id" SERIAL NOT NULL, "provider" text NOT NULL, "deviceId" text NOT NULL, "part" text NOT NULL, "action" text NOT NULL, "arguments" jsonb NOT NULL, "effects" jsonb, "onlyOff" boolean NOT NULL DEFAULT false, "refused" boolean NOT NULL DEFAULT false, "delivered" boolean NOT NULL DEFAULT true, "attemptId" character varying, "resourceId" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_device_desired_state" PRIMARY KEY ("id"), CONSTRAINT "FK_device_desired_state_attempt" FOREIGN KEY ("attemptId") REFERENCES "resource_usage_lifecycle_attempt"("id") ON DELETE SET NULL ON UPDATE NO ACTION, CONSTRAINT "FK_device_desired_state_resource" FOREIGN KEY ("resourceId") REFERENCES "resource"("id") ON DELETE SET NULL ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_device_desired_state_device" ON "device_desired_state" ("provider", "deviceId", "part")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_device_desired_state_attempt" ON "device_desired_state" ("attemptId")`);
    await queryRunner.query(
      `CREATE TABLE "device_interruption" ("provider" text NOT NULL, "deviceId" text NOT NULL, "mode" text NOT NULL DEFAULT 'restore', "lastRestore" jsonb, CONSTRAINT "PK_device_interruption" PRIMARY KEY ("provider", "deviceId"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "device_interruption"`);
    await queryRunner.query(`DROP TABLE "device_desired_state"`);
  }
}
