import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLES = ['http_device', 'mqtt_device'];

/**
 * Devices have no type and no model any more (ATT-1688): the definitions of HTTP and MQTT devices are strict, so the two
 * keys leave every stored one. The values cannot come back.
 */
export class DeviceWithoutTypeAndModel1797900000000 implements MigrationInterface {
  name = 'DeviceWithoutTypeAndModel1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(`UPDATE "${table}" SET "definition" = "definition" - 'type' - 'model'
         WHERE jsonb_typeof("definition") = 'object' AND "definition" ?| ARRAY['type', 'model']`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(
        `UPDATE "${table}" SET "definition" = jsonb_build_object('type', 'other', 'model', NULL) || "definition"
         WHERE jsonb_typeof("definition") = 'object'`,
      );
    }
  }
}
