import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { PostgresBaseline1760000000000 } from './1760000000000-baseline';
import { MqttServerDropManagementPort1797900000000 } from './1797900000000-mqtt-server-drop-management-port';

jest.setTimeout(120_000);

const columns = (source: DataSource) =>
  source
    .query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'mqtt_server' AND table_schema = current_schema()`,
    )
    .then((rows: Array<{ column_name: string }>) => rows.map((row) => row.column_name));

describe('MqttServerDropManagementPort1797900000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: [PostgresBaseline1760000000000], migrationsRun: true });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await closeTestDataSource(source);
  });

  it('drops the column and brings it back empty on the way down', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await source.query(
      `INSERT INTO "mqtt_server" (name, host, port, "managementPort") VALUES ('B', 'b.invalid', 1883, 25671)`,
    );
    await source.query(`INSERT INTO "mqtt_server" (name, host, port) VALUES ('Default', 'c.invalid', 1883)`);
    const runner = source.createQueryRunner();
    try {
      await new MqttServerDropManagementPort1797900000000().up(runner);
      // Admins learn which port to enter again in the RabbitMQ card; servers without one are not named.
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/MQTT server \d+ "B" had RabbitMQ management port 25671/),
      );
      expect(await columns(source)).not.toContain('managementPort');
      expect(await source.query(`SELECT name, port FROM "mqtt_server" ORDER BY id`)).toEqual([
        { name: 'B', port: 1883 },
        { name: 'Default', port: 1883 },
      ]);

      await new MqttServerDropManagementPort1797900000000().down(runner);
      expect(await source.query(`SELECT "managementPort" FROM "mqtt_server"`)).toEqual([
        { managementPort: null },
        { managementPort: null },
      ]);
      // Again with the column empty, then without the column: nothing to report.
      await new MqttServerDropManagementPort1797900000000().up(runner);
      await new MqttServerDropManagementPort1797900000000().up(runner);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      await runner.release();
    }
  });
});
