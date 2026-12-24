import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { MqttClientIdModes1798200000000 } from './1798200000000-mqtt-client-id-modes';

jest.setTimeout(120_000);

describe('MqttClientIdModes1798200000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new MqttClientIdModes1798200000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };

  it('keeps an entered client ID for every server and gives the others automatic ones', async () => {
    await run('down');
    for (const [name, clientId] of [
      ['entered', 'workshop'],
      ['empty', ''],
      ['blank', '  '],
      ['none', null],
    ]) {
      await source.query(`INSERT INTO "mqtt_server" (name, host, port, "clientId") VALUES ($1, 'b', 1883, $2)`, [
        name,
        clientId,
      ]);
    }

    await run('up');

    const rows = await source.query(
      `SELECT name, "clientIdMode" AS mode, "clientId" AS id, "clientIdNamePosition" AS position,
        "clientIdsByServer" AS list FROM "mqtt_server" ORDER BY id`,
    );
    const defaults = { position: 'after', list: [] };
    expect(rows).toHaveLength(4);
    expect(rows).toEqual(
      expect.arrayContaining([
        { name: 'entered', mode: 'shared', id: 'workshop', ...defaults },
        { name: 'empty', mode: 'automatic', id: null, ...defaults },
        { name: 'blank', mode: 'automatic', id: null, ...defaults },
        { name: 'none', mode: 'automatic', id: null, ...defaults },
      ]),
    );
  });
});
