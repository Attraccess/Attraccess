import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PIN entries of PCs and iPads in the audit log: which events have their entry already, and the photos of an entry.
 * iPads that exist already have not chosen whether they take photos, so they take none.
 */
export class CompanionPinAudit1799200000000 implements MigrationInterface {
  name = 'CompanionPinAudit1799200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "pinPhotos" boolean`);
    await queryRunner.query(`ALTER TABLE "companion_device" ADD "cameraAccess" text`);
    await queryRunner.query(
      `CREATE TABLE "companion_pin_event" (
        "operationId" character varying NOT NULL,
        "deviceId" integer NOT NULL,
        "recordedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_companion_pin_event" PRIMARY KEY ("operationId")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_companion_pin_event_device" ON "companion_pin_event" ("deviceId", "recordedAt")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_companion_pin_event_recorded" ON "companion_pin_event" ("recordedAt")`);
    await queryRunner.query(
      `CREATE TABLE "audit_photo" (
        "operationId" character varying NOT NULL,
        "camera" character varying NOT NULL,
        "deviceId" integer NOT NULL,
        "state" character varying NOT NULL,
        "reason" character varying,
        "filename" character varying,
        "size" integer,
        "uploadTokenHash" character varying(64),
        "uploadUntil" TIMESTAMP WITH TIME ZONE,
        "recordedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_audit_photo" PRIMARY KEY ("operationId", "camera")
      )`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_audit_photo_upload_token" ON "audit_photo" ("uploadTokenHash")`);
    await queryRunner.query(`CREATE INDEX "IDX_audit_photo_device" ON "audit_photo" ("deviceId", "recordedAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "audit_photo"`);
    await queryRunner.query(`DROP TABLE "companion_pin_event"`);
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "cameraAccess"`);
    await queryRunner.query(`ALTER TABLE "companion_device" DROP COLUMN "pinPhotos"`);
  }
}
