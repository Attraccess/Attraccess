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
  afterEach(() => closeTestDataSource(source));

  it('drops the column and brings it back empty on the way down', async () => {
    await source.query(
      `INSERT INTO "mqtt_server" (name, host, port, "managementPort") VALUES ('B', 'b.invalid', 1883, 25671)`,
    );
    const runner = source.createQueryRunner();
    try {
      await new MqttServerDropManagementPort1797900000000().up(runner);
      expect(await columns(source)).not.toContain('managementPort');
      expect(await source.query(`SELECT name, port FROM "mqtt_server"`)).toEqual([{ name: 'B', port: 1883 }]);

      await new MqttServerDropManagementPort1797900000000().down(runner);
      expect(await source.query(`SELECT "managementPort" FROM "mqtt_server"`)).toEqual([{ managementPort: null }]);
    } finally {
      await runner.release();
    }
  });
});
