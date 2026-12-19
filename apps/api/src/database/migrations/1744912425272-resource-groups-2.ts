import { MigrationInterface, QueryRunner } from 'typeorm';

export class ResourceGroups21744912425272 implements MigrationInterface {
  name = 'ResourceGroups21744912425272';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction_user"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_introduction_user" RENAME TO "resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_275626e28c839888d63e6a7d2c1" FOREIGN KEY ("receiverUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bef5cdb0c4699414e813acfb683" FOREIGN KEY ("tutorUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "temporary_resource_introduction" RENAME TO "resource_introduction"`);
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceGroupId"`);
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceId"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_groups_resource_group" ("resourceId" integer NOT NULL, "resourceGroupId" integer NOT NULL, PRIMARY KEY ("resourceId", "resourceGroupId"))`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_groups_resource_group"("resourceId", "resourceGroupId") SELECT "resourceId", "resourceGroupId" FROM "resource_groups_resource_group"`,
    );
    await queryRunner.query(`DROP TABLE "resource_groups_resource_group"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_groups_resource_group" RENAME TO "resource_groups_resource_group"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceGroupId" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceId" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceGroupId"`);
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceId"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction_user"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_introduction_user" RENAME TO "resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_275626e28c839888d63e6a7d2c1" FOREIGN KEY ("receiverUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bef5cdb0c4699414e813acfb683" FOREIGN KEY ("tutorUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "temporary_resource_introduction" RENAME TO "resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction_user"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_introduction_user" RENAME TO "resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "temporary_resource_introduction" RENAME TO "resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "temporary_resource_introduction" RENAME TO "resource_introduction"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_11b97895c6e9f5162c38604b33" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4e171c0f4e2b274666de9daeba" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_1965529b5359163f498e97b6979" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_c2d6d85b029dbc3a18432ac0475" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction_user"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_introduction_user" RENAME TO "resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_275626e28c839888d63e6a7d2c1" FOREIGN KEY ("receiverUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bef5cdb0c4699414e813acfb683" FOREIGN KEY ("tutorUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_c99fa831a952f9954fa435705ba" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "temporary_resource_introduction" RENAME TO "resource_introduction"`);
    await queryRunner.query(`DROP INDEX "IDX_11b97895c6e9f5162c38604b33"`);
    await queryRunner.query(`DROP INDEX "IDX_4e171c0f4e2b274666de9daeba"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_resource_groups_resource_group" ("resourceId" integer NOT NULL, "resourceGroupId" integer NOT NULL, CONSTRAINT "FK_11b97895c6e9f5162c38604b331" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE CASCADE ON UPDATE CASCADE, CONSTRAINT "FK_4e171c0f4e2b274666de9daeba6" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, PRIMARY KEY ("resourceId", "resourceGroupId"))`,
    );
    await queryRunner.query(
      `INSERT INTO "temporary_resource_groups_resource_group"("resourceId", "resourceGroupId") SELECT "resourceId", "resourceGroupId" FROM "resource_groups_resource_group"`,
    );
    await queryRunner.query(`DROP TABLE "resource_groups_resource_group"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_resource_groups_resource_group" RENAME TO "resource_groups_resource_group"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_11b97895c6e9f5162c38604b33" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4e171c0f4e2b274666de9daeba" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_4e171c0f4e2b274666de9daeba"`);
    await queryRunner.query(`DROP INDEX "IDX_11b97895c6e9f5162c38604b33"`);
    await queryRunner.query(
      `ALTER TABLE "resource_groups_resource_group" RENAME TO "temporary_resource_groups_resource_group"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_groups_resource_group" ("resourceId" integer NOT NULL, "resourceGroupId" integer NOT NULL, PRIMARY KEY ("resourceId", "resourceGroupId"))`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_groups_resource_group"("resourceId", "resourceGroupId") SELECT "resourceId", "resourceGroupId" FROM "temporary_resource_groups_resource_group"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_groups_resource_group"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_4e171c0f4e2b274666de9daeba" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_11b97895c6e9f5162c38604b33" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(`ALTER TABLE "resource_introduction" RENAME TO "temporary_resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "temporary_resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction"`);
    await queryRunner.query(
      `ALTER TABLE "resource_introduction_user" RENAME TO "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer NOT NULL, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction_user"`);
    await queryRunner.query(`DROP INDEX "IDX_4e171c0f4e2b274666de9daeba"`);
    await queryRunner.query(`DROP INDEX "IDX_11b97895c6e9f5162c38604b33"`);
    await queryRunner.query(`ALTER TABLE "resource_introduction" RENAME TO "temporary_resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "temporary_resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction"`);
    await queryRunner.query(`ALTER TABLE "resource_introduction" RENAME TO "temporary_resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "temporary_resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction"`);
    await queryRunner.query(
      `ALTER TABLE "resource_introduction_user" RENAME TO "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction_user"`);
    await queryRunner.query(`ALTER TABLE "resource_introduction" RENAME TO "temporary_resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_275626e28c839888d63e6a7d2c1" FOREIGN KEY ("receiverUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bef5cdb0c4699414e813acfb683" FOREIGN KEY ("tutorUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "temporary_resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction"`);
    await queryRunner.query(
      `ALTER TABLE "resource_introduction_user" RENAME TO "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction_user"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceId" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceGroupId" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceId"`);
    await queryRunner.query(`DROP INDEX "IDX_resource_groups_resource_group_resourceGroupId"`);
    await queryRunner.query(
      `ALTER TABLE "resource_groups_resource_group" RENAME TO "temporary_resource_groups_resource_group"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_groups_resource_group" ("resourceId" integer NOT NULL, "resourceGroupId" integer NOT NULL, CONSTRAINT "FK_resource_groups_resource_group_resourceGroupId" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT "FK_resource_groups_resource_group_resourceId" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE CASCADE ON UPDATE CASCADE, PRIMARY KEY ("resourceId", "resourceGroupId"))`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_groups_resource_group"("resourceId", "resourceGroupId") SELECT "resourceId", "resourceGroupId" FROM "temporary_resource_groups_resource_group"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_groups_resource_group"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceId" ON "resource_groups_resource_group" ("resourceId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_resource_groups_resource_group_resourceGroupId" ON "resource_groups_resource_group" ("resourceGroupId") `,
    );
    await queryRunner.query(`ALTER TABLE "resource_introduction" RENAME TO "temporary_resource_introduction"`);
    await queryRunner.query(
      `CREATE TABLE "resource_introduction" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "receiverUserId" integer NOT NULL, "tutorUserId" integer, "completedAt" datetime NOT NULL DEFAULT (datetime('now')), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_1693bbfb15013a1ec119e9f9c0d" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_resource_introduction_resource_group" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_275626e28c839888d63e6a7d2c1" FOREIGN KEY ("receiverUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bef5cdb0c4699414e813acfb683" FOREIGN KEY ("tutorUserId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction"("id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId") SELECT "id", "resourceId", "receiverUserId", "tutorUserId", "completedAt", "createdAt", "resourceGroupId" FROM "temporary_resource_introduction"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction"`);
    await queryRunner.query(
      `ALTER TABLE "resource_introduction_user" RENAME TO "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(
      `CREATE TABLE "resource_introduction_user" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "resourceId" integer, "userId" integer NOT NULL, "grantedAt" datetime NOT NULL DEFAULT (datetime('now')), "resourceGroupId" integer, CONSTRAINT "FK_resource_introduction_user_resource_group" FOREIGN KEY ("resourceGroupId") REFERENCES "resource_group" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_12a2193fc2a76b7cbc8fcb1aef8" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_resource_introduction_user_resource" FOREIGN KEY ("resourceId") REFERENCES "resource" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `INSERT INTO "resource_introduction_user"("id", "resourceId", "userId", "grantedAt", "resourceGroupId") SELECT "id", "resourceId", "userId", "grantedAt", "resourceGroupId" FROM "temporary_resource_introduction_user"`,
    );
    await queryRunner.query(`DROP TABLE "temporary_resource_introduction_user"`);
  }
}
