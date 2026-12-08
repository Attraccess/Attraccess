import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Introduction group conversations (ATT-1555): a conversation may name the resource and the user who asks for an
 * introduction to it. The unique index keeps one conversation per pair; 1:1 conversations leave both columns NULL.
 *
 * Going down deletes the group conversations with their messages, because the old schema only knows 1:1 ones.
 */
export class IntroductionConversations1797000000000 implements MigrationInterface {
  name = 'IntroductionConversations1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "conversation" ADD "introductionResourceId" integer`);
    await queryRunner.query(`ALTER TABLE "conversation" ADD "introductionRequesterId" integer`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_conversation_introduction" ON "conversation" ` +
        `("introductionResourceId", "introductionRequesterId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "conversation" WHERE "introductionResourceId" IS NOT NULL`);
    await queryRunner.query(`DROP INDEX "IDX_conversation_introduction"`);
    await queryRunner.query(`ALTER TABLE "conversation" DROP COLUMN "introductionRequesterId"`);
    await queryRunner.query(`ALTER TABLE "conversation" DROP COLUMN "introductionResourceId"`);
  }
}
