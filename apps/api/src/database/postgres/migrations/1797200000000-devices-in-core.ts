import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Devices in core (ATT-1575): self-defined HTTP and MQTT devices, and flows that stopped because they could not be
 * converted.
 */
export class DevicesInCore1797200000000 implements MigrationInterface {
  name = 'DevicesInCore1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "custom_device" ("id" uuid NOT NULL, "name" text NOT NULL, "definition" jsonb NOT NULL, ` +
        `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "PK_custom_device" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`ALTER TABLE "flow" ADD "stopped" jsonb`);
  }

  public async down(): Promise<void> {
    throw new Error(
      'This update cannot be undone: flows were converted to devices. Restore the database backup made before it.',
    );
  }
}
