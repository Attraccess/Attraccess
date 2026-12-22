import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pictures of devices (ATT-1701): the product pictures and logos providers hand over, shared by the devices that name
 * them, and the pictures administrators upload for single devices. The files are below `STORAGE_ROOT/cdn`.
 */
export class DevicePictures1798100000000 implements MigrationInterface {
  name = 'DevicePictures1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "device_picture" ("provider" text NOT NULL, "kind" text NOT NULL, "key" text NOT NULL, "status" text NOT NULL DEFAULT 'pending', "filename" text, "version" text NOT NULL DEFAULT '', "failures" integer NOT NULL DEFAULT 0, "retryAt" TIMESTAMP WITH TIME ZONE, "claimedUntil" TIMESTAMP WITH TIME ZONE, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_device_picture" PRIMARY KEY ("provider", "kind", "key"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "device_picture_upload" ("provider" text NOT NULL, "deviceId" text NOT NULL, "filename" text NOT NULL, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_device_picture_upload" PRIMARY KEY ("provider", "deviceId"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "device_picture_upload"`);
    await queryRunner.query(`DROP TABLE "device_picture"`);
  }
}
