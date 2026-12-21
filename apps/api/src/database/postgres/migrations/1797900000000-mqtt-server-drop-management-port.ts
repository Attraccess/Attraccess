import { Logger } from '@nestjs/common';
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The RabbitMQ management port moved into the RabbitMQ plugin's own storage (ATT-1695): core no longer knows it.
 * Admins re-enter a non-default port in the plugin's card on the MQTT server.
 */
export class MqttServerDropManagementPort1797900000000 implements MigrationInterface {
  name = 'MqttServerDropManagementPort1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const ports: Array<{ id: number; name: string; managementPort: number }> = (await queryRunner.hasColumn(
      'mqtt_server',
      'managementPort',
    ))
      ? await queryRunner.query(
          `SELECT "id", "name", "managementPort" FROM "mqtt_server" WHERE "managementPort" IS NOT NULL ORDER BY "id"`,
        )
      : [];
    await queryRunner.query(`ALTER TABLE "mqtt_server" DROP COLUMN IF EXISTS "managementPort"`);
    // Logged after the drop, so a failed migration (rolled back, nothing lost) reports nothing.
    const logger = new Logger('MqttServerDropManagementPort');
    for (const { id, name, managementPort } of ports) {
      logger.warn(
        `MQTT server ${id} "${name}" had RabbitMQ management port ${managementPort}, which is no longer stored here. ` +
          'Enter it again in the RabbitMQ card of the server.',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The values are gone for good; the column returns empty.
    await queryRunner.query(`ALTER TABLE "mqtt_server" ADD COLUMN IF NOT EXISTS "managementPort" integer`);
  }
}
