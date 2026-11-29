import { MigrationInterface, QueryRunner } from 'typeorm';

/** The Sparkplug B feed settings per MQTT server and the metrics plugins add to the feed (ATT-1445). */
export class ScadaFeed1796600000001 implements MigrationInterface {
  name = 'ScadaFeed1796600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "scada_feed" ("mqttServerId" integer NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "groupId" text NOT NULL, "edgeNodeId" text NOT NULL, "primaryHostId" text, "categories" jsonb NOT NULL, "pluginCategories" jsonb NOT NULL DEFAULT '{}', "personalData" character varying NOT NULL DEFAULT 'off', "pseudonymSecret" text NOT NULL, "bdSeq" integer NOT NULL DEFAULT '-1', "revision" integer NOT NULL DEFAULT '0', "status" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_2a4ebd9c4ba4ea3a588147fe288" PRIMARY KEY ("mqttServerId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "scada_plugin_data" ("pluginName" character varying NOT NULL, "targetKey" character varying NOT NULL, "resourceId" integer, "deviceKey" character varying, "metrics" jsonb NOT NULL, "values" jsonb NOT NULL DEFAULT '{}', "feedValues" jsonb NOT NULL DEFAULT '{}', "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6a6389a3d5c7ccb1ff814f37de8" PRIMARY KEY ("pluginName", "targetKey"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_scada_plugin_data_resource" ON "scada_plugin_data" ("resourceId")`);
    await queryRunner.query(
      `ALTER TABLE "scada_feed" ADD CONSTRAINT "FK_2a4ebd9c4ba4ea3a588147fe288" FOREIGN KEY ("mqttServerId") REFERENCES "mqtt_server"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "scada_plugin_data" ADD CONSTRAINT "FK_efb54d6292e2bc8c4ca861b2979" FOREIGN KEY ("resourceId") REFERENCES "resource"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "scada_plugin_data"`);
    await queryRunner.query(`DROP TABLE "scada_feed"`);
  }
}
