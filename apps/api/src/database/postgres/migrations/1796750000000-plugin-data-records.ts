import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The host's own record of each plugin's data (ATT-1529), written when the plugin's storage migrates and backfilled
 * at boot: the physical tables its committed versions created, its storage bookkeeping names, the protection it
 * declares and the plugin ids it had before the id followed the plugin name. Listing and deleting the data of a
 * plugin that is no longer installed then needs no plugin bundle.
 */
export class PluginDataRecords1796750000000 implements MigrationInterface {
  name = 'PluginDataRecords1796750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "plugin_data_record" (` +
        `"pluginName" varchar(214) PRIMARY KEY NOT NULL, ` +
        `"namespace" varchar(64), ` +
        `"legacyNamespace" varchar(64), ` +
        `"tables" jsonb NOT NULL DEFAULT '[]', ` +
        `"storageRecorded" boolean NOT NULL DEFAULT false, ` +
        `"protection" jsonb, ` +
        `"legacyPluginIds" jsonb NOT NULL DEFAULT '[]', ` +
        `"updatedAt" timestamptz NOT NULL DEFAULT now())`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "plugin_data_record"`);
  }
}
