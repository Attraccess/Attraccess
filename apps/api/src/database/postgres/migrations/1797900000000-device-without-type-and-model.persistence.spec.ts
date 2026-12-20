import { HttpDeviceDefinitionSchema, MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { DeviceWithoutTypeAndModel1797900000000 } from './1797900000000-device-without-type-and-model';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

type Row = { id: string; name: string; definition: Record<string, unknown> };

const HTTP = {
  connections: [{ id: 'web', baseUrl: 'http://10.0.0.5', login: { type: 'none' }, headers: [] }],
  states: [],
  actions: [],
};
const MQTT = { discoveryId: null, serverId: 1, availability: null, states: [], events: [], actions: [] };

describe('DeviceWithoutTypeAndModel1797900000000 (persistence)', () => {
  let source: DataSource;
  const migration = new DeviceWithoutTypeAndModel1797900000000();
  const ids = { lock: randomUUID(), model: randomUUID(), found: randomUUID(), clean: randomUUID() };
  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const add = (table: string, id: string, name: string, definition: object) =>
    source.query(
      `INSERT INTO "${table}" ("id", "name", "definition", "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())`,
      [id, name, JSON.stringify(definition)],
    );
  const rows = (table: string): Promise<Row[]> =>
    source.query(`SELECT "id", "name", "definition" FROM "${table}" ORDER BY "name"`);

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(DeviceWithoutTypeAndModel1797900000000);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
    await source.query(
      `INSERT INTO "mqtt_server" ("id", "name", "host", "port") VALUES (1, 'Workshop', 'localhost', 1883)`,
    );
    await add('http_device', ids.lock, 'Door', { ...HTTP, type: 'lock', model: null });
    await add('http_device', ids.model, 'Meter', { ...HTTP, type: 'meter', model: 'Acme M1' });
    await add('mqtt_device', ids.found, 'Found plug', {
      ...MQTT,
      discoveryId: 'plug-1',
      type: 'plug',
      model: 'Tasmota Sonoff',
    });
    await add('mqtt_device', ids.clean, 'Clean', MQTT);
  });
  afterEach(() => closeTestDataSource(source));

  it('takes type and model out of every definition and keeps the rest', async () => {
    await run('up');

    const [door, meter] = await rows('http_device');
    expect(door.definition).toEqual(HTTP);
    expect(meter.definition).toEqual(HTTP);
    const [clean, found] = await rows('mqtt_device');
    expect(clean.definition).toEqual(MQTT);
    expect(found.definition).toEqual({ ...MQTT, discoveryId: 'plug-1' });
  });

  it('leaves definitions that load, show, edit and save with the strict schemas', async () => {
    await run('up');

    for (const { definition } of await rows('http_device')) {
      const parsed = HttpDeviceDefinitionSchema.parse(definition);
      expect(HttpDeviceDefinitionSchema.parse({ ...parsed, states: [] })).toEqual({ ...parsed, states: [] });
    }
    for (const { definition } of await rows('mqtt_device')) MqttDeviceDefinitionSchema.parse(definition);
    // What was stored before is rejected by the strict schemas: the migration is needed.
    expect(HttpDeviceDefinitionSchema.safeParse({ ...HTTP, type: 'lock', model: null }).success).toBe(false);
  });

  it('can run twice', async () => {
    await run('up');
    await run('up');

    expect((await rows('http_device'))[0].definition).toEqual(HTTP);
  });

  it('restores the keys with their defaults on the way down, without touching the rest', async () => {
    await run('up');
    await run('down');

    const [door] = await rows('http_device');
    expect(door.definition).toEqual({ ...HTTP, type: 'other', model: null });
    const [, found] = await rows('mqtt_device');
    expect(found.definition).toEqual({ ...MQTT, discoveryId: 'plug-1', type: 'other', model: null });
  });
});
