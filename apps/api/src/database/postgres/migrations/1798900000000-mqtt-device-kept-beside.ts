import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Which other device an MQTT device is kept alongside, after somebody said both shall stay. */
export class MqttDeviceKeptBeside1798900000000 implements MigrationInterface {
  name = 'MqttDeviceKeptBeside1798900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mqtt_device" ADD "keptBeside" text`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mqtt_device" DROP COLUMN "keptBeside"`);
  }
}
