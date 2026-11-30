import { MigrationInterface, QueryRunner } from 'typeorm';

/** Counts the changes of a SCADA feed's personal data setting, so that a feed version never returns (ATT-1445). */
export class ScadaFeedPersonalDataRevision1796600000002 implements MigrationInterface {
  name = 'ScadaFeedPersonalDataRevision1796600000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scada_feed" ADD "personalDataRevision" integer NOT NULL DEFAULT '0'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scada_feed" DROP COLUMN "personalDataRevision"`);
  }
}
