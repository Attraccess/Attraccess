import { MigrationInterface, QueryRunner } from 'typeorm';

/** How the MQTT client ID is chosen (ATT-1675). A server with an entered ID keeps it; the others get automatic ones. */
export class MqttClientIdModes1798200000000 implements MigrationInterface {
  name = 'MqttClientIdModes1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mqtt_server" ADD "clientIdMode" text NOT NULL DEFAULT 'automatic'`);
    await queryRunner.query(`ALTER TABLE "mqtt_server" ADD "clientIdNamePosition" text NOT NULL DEFAULT 'after'`);
    await queryRunner.query(`ALTER TABLE "mqtt_server" ADD "clientIdsByServer" jsonb NOT NULL DEFAULT '[]'`);
    // The web form saved "no client ID" as an empty text.
    await queryRunner.query(`UPDATE "mqtt_server" SET "clientId" = NULL WHERE trim("clientId") = ''`);
    await queryRunner.query(`UPDATE "mqtt_server" SET "clientIdMode" = 'shared' WHERE "clientId" IS NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mqtt_server" DROP COLUMN "clientIdsByServer"`);
    await queryRunner.query(`ALTER TABLE "mqtt_server" DROP COLUMN "clientIdNamePosition"`);
    await queryRunner.query(`ALTER TABLE "mqtt_server" DROP COLUMN "clientIdMode"`);
  }
}
