import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Filter configurations of the statistics page that people save for themselves. */
export class StatisticsSavedViews1799400000000 implements MigrationInterface {
  name = 'StatisticsSavedViews1799400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "statistics_saved_view" (
        "id" SERIAL NOT NULL,
        "userId" integer NOT NULL,
        "name" text NOT NULL,
        "nameKey" text NOT NULL,
        "period" text NOT NULL,
        "startDate" text,
        "endDate" text,
        "userIds" jsonb NOT NULL,
        "resourceIds" jsonb NOT NULL,
        "groupId" integer,
        "maxSessionHours" integer,
        "isStartView" boolean NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_statistics_saved_view" PRIMARY KEY ("id"),
        CONSTRAINT "FK_statistics_saved_view_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_statistics_saved_view_user_name" ON "statistics_saved_view" ("userId", "nameKey")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_statistics_saved_view_user_start" ON "statistics_saved_view" ("userId") WHERE "isStartView"`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Without the table nothing knows these tiles, and nobody could remove them.
    await queryRunner.query(`DELETE FROM "dashboard_pin" WHERE "itemType" = 'statistics-view'`);
    await queryRunner.query(`DROP TABLE "statistics_saved_view"`);
  }
}
