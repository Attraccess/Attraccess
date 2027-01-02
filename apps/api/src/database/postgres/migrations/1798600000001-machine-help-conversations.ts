import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Group conversations with everyone who manages a machine (ATT-1760): one per machine and person asking for help.
 * Other conversations leave both columns NULL.
 *
 * Going down deletes these conversations with their messages, because the old schema would show them as 1:1 ones.
 */
export class MachineHelpConversations1798600000001 implements MigrationInterface {
  name = 'MachineHelpConversations1798600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "conversation" ADD "machineHelpResourceId" integer`);
    await queryRunner.query(`ALTER TABLE "conversation" ADD "machineHelpRequesterId" integer`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_conversation_machine_help" ON "conversation" ` +
        `("machineHelpResourceId", "machineHelpRequesterId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "conversation" WHERE "machineHelpResourceId" IS NOT NULL`);
    await queryRunner.query(`DROP INDEX "IDX_conversation_machine_help"`);
    await queryRunner.query(`ALTER TABLE "conversation" DROP COLUMN "machineHelpRequesterId"`);
    await queryRunner.query(`ALTER TABLE "conversation" DROP COLUMN "machineHelpResourceId"`);
  }
}
