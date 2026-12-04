import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SCADA feeds send their current values as NDATA/DDATA right after each birth, for hosts such as WAGO VC Hub that
 * take no values from births. On by default, existing feeds included.
 */
export class ScadaFeedPublishValuesAfterBirth1796700000001 implements MigrationInterface {
  name = 'ScadaFeedPublishValuesAfterBirth1796700000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scada_feed" ADD "publishValuesAfterBirth" boolean NOT NULL DEFAULT true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scada_feed" DROP COLUMN "publishValuesAfterBirth"`);
  }
}
