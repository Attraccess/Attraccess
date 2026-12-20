import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The RabbitMQ management port moved into the RabbitMQ plugin's own storage (ATT-1695): core no longer knows it.
 * Admins re-enter a non-default port in the plugin's card on the MQTT server.
 */
export class MqttServerDropManagementPort1797900000000 implements MigrationInterface {
  name = 'MqttServerDropManagementPort1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mqtt_server" DROP COLUMN IF EXISTS "managementPort"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The values are gone for good; the column returns empty.
    await queryRunner.query(`ALTER TABLE "mqtt_server" ADD COLUMN IF NOT EXISTS "managementPort" integer`);
  }
}
