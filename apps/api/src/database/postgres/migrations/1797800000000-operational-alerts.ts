import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * System alerts and the notification centre (ATT-1164): `operational_alert` holds the shared state of each reported
 * persistent failure (one row per key, pending or open), `user_notification` every notification a user received.
 */
export class OperationalAlerts1797800000000 implements MigrationInterface {
  name = 'OperationalAlerts1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "user_notification" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "category" character varying(150) NOT NULL, "title" character varying(500) NOT NULL, "body" text NOT NULL, "url" character varying(500), "severity" character varying(16) NOT NULL DEFAULT 'info', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "readAt" TIMESTAMP WITH TIME ZONE, "alertKey" character varying(200), "resolvedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_8840aac86dec5f669c541ce67d4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_9eaa8c44a1741b5d69af5b3f2c" ON "user_notification"  ("createdAt") `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_4e1e5b3845ad2953823d9f883e" ON "user_notification"  ("userId", "alertKey") WHERE "alertKey" IS NOT NULL AND "resolvedAt" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_587d60caa1b912387d28bdb1de" ON "user_notification"  ("userId", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_notification_unread" ON "user_notification"  ("userId") WHERE "readAt" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "operational_alert" ("id" SERIAL NOT NULL, "key" character varying(200) NOT NULL, "type" character varying(100) NOT NULL, "severity" character varying(16) NOT NULL, "status" character varying(16) NOT NULL, "scope" character varying(16) NOT NULL DEFAULT 'global', "requiredPermission" character varying(100) NOT NULL, "titleKey" character varying(100) NOT NULL, "titleParams" jsonb NOT NULL DEFAULT '{}', "bodyKey" character varying(100) NOT NULL, "bodyParams" jsonb NOT NULL DEFAULT '{}', "link" character varying(300), "detail" character varying(300), "minOccurrences" integer NOT NULL, "openAfterMs" integer NOT NULL, "withoutEmail" boolean NOT NULL DEFAULT false, "firstSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL, "lastSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL, "occurrenceCount" integer NOT NULL DEFAULT '1', "openedAt" TIMESTAMP WITH TIME ZONE, "lastNotifiedAt" TIMESTAMP WITH TIME ZONE, "notificationCount" integer NOT NULL DEFAULT '0', "failingInstances" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "PK_e8983db7aef27a5611ef8554765" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4fd6c287ecda7995a3fd177ad1" ON "operational_alert"  ("key") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_365600e087c690e3e4bb8853c3" ON "operational_alert"  ("status", "type") `,
    );
    await queryRunner.query(
      `ALTER TABLE "user_notification" ADD CONSTRAINT "FK_dce2a8927967051c447ae10bc8b" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_notification" DROP CONSTRAINT "FK_dce2a8927967051c447ae10bc8b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_365600e087c690e3e4bb8853c3"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_4fd6c287ecda7995a3fd177ad1"`);
    await queryRunner.query(`DROP TABLE "operational_alert"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_user_notification_unread"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_587d60caa1b912387d28bdb1de"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_4e1e5b3845ad2953823d9f883e"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9eaa8c44a1741b5d69af5b3f2c"`);
    await queryRunner.query(`DROP TABLE "user_notification"`);
  }
}
