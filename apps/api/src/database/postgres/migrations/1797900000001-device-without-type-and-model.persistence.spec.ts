import { HttpDeviceDefinitionSchema, MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import { HttpDevice, MqttDevice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { httpDescriptionOf } from '../../../devices/custom/model/http-description';
import { mqttDescriptionOf } from '../../../devices/custom/model/mqtt-description';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmHttpDeviceStore } from '../../adapters/devices/typeorm-http-device.store';
import { TypeOrmMqttDeviceStore } from '../../adapters/devices/typeorm-mqtt-device.store';
import { DeviceWithoutTypeAndModel1797900000001 } from './1797900000001-device-without-type-and-model';
import { MqttDeviceKeptBeside1798900000000 } from './1798900000000-mqtt-device-kept-beside';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

type Row = { id: string; name: string; definition: Record<string, unknown> };

const HTTP = {
  connections: [{ id: 'web', baseUrl: 'http://10.0.0.5', login: { type: 'none' }, headers: [] }],
  states: [],
  actions: [],
};
/** A former lock: its action asked for a confirmation because of the type. */
const LOCK = { ...HTTP, actions: [{ key: 'open', name: 'Open', request: { connectionId: 'web', path: '/open' } }] };
const MQTT = { discoveryId: null, serverId: 1, availability: null, states: [], events: [], actions: [] };

describe('DeviceWithoutTypeAndModel1797900000001 (persistence)', () => {
  let source: DataSource;
  const migration = new DeviceWithoutTypeAndModel1797900000001();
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
    const index = postgresMigrations.indexOf(DeviceWithoutTypeAndModel1797900000001);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
    await source.query(
      `INSERT INTO "mqtt_server" ("id", "name", "host", "port") VALUES (1, 'Workshop', 'localhost', 1883)`,
    );
    await add('http_device', ids.lock, 'Door', { ...LOCK, type: 'lock', model: null });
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
    expect(door.definition).toEqual(LOCK);
    expect(meter.definition).toEqual(HTTP);
    const [clean, found] = await rows('mqtt_device');
    expect(clean.definition).toEqual(MQTT);
    expect(found.definition).toEqual({ ...MQTT, discoveryId: 'plug-1' });
  });

  it('leaves devices that load, show, edit and save with the strict schemas', async () => {
    await run('up');
    // The stores read with the entities of today, which have the columns of later migrations.
    const runner = source.createQueryRunner();
    await new MqttDeviceKeptBeside1798900000000().up(runner);
    await runner.release();
    const http = new TypeOrmHttpDeviceStore(source.getRepository(HttpDevice));
    const mqtt = new TypeOrmMqttDeviceStore(source.getRepository(MqttDevice));

    for (const record of await http.list()) {
      const definition = HttpDeviceDefinitionSchema.parse(record.definition);
      const shown = httpDescriptionOf({ ...record, definition });
      expect(shown).not.toHaveProperty('type');
      expect(shown).not.toHaveProperty('model');
      const edited = { ...definition, states: [] };
      const saved = await http.update(record.id, { name: `${record.name} (edited)`, definition: edited });
      expect(await http.find(record.id)).toEqual(saved);
      expect(HttpDeviceDefinitionSchema.parse(saved?.definition)).toEqual(edited);
    }
    for (const record of await mqtt.list()) {
      const definition = MqttDeviceDefinitionSchema.parse(record.definition);
      expect(mqttDescriptionOf({ ...record, definition })).not.toHaveProperty('model');
      const saved = await mqtt.update(record.id, { name: `${record.name} (edited)`, definition });
      expect(MqttDeviceDefinitionSchema.parse((await mqtt.find(record.id))?.definition)).toEqual(definition);
      expect(saved?.name).toBe(`${record.name} (edited)`);
    }
    // The former lock runs without a confirmation now.
    const door = await http.find(ids.lock);
    if (!door) throw new Error('The former lock is gone');
    const doorShown = httpDescriptionOf({ ...door, definition: HttpDeviceDefinitionSchema.parse(door.definition) });
    expect(doorShown.parts.flatMap(({ actions }) => actions).map(({ guard }) => guard)).toEqual([undefined]);
    // What was stored before is rejected by the strict schemas: the migration is needed.
    expect(HttpDeviceDefinitionSchema.safeParse({ ...HTTP, type: 'lock', model: null }).success).toBe(false);
  });

  it('can run twice', async () => {
    await run('up');
    const once = await rows('http_device').then(async (http) => [...http, ...(await rows('mqtt_device'))]);
    await run('up');

    expect([...(await rows('http_device')), ...(await rows('mqtt_device'))]).toEqual(once);
  });

  it('restores the keys with their defaults on the way down, without touching the rest', async () => {
    await run('up');
    await run('down');

    const [door] = await rows('http_device');
    expect(door.definition).toEqual({ ...LOCK, type: 'other', model: null });
    const [, found] = await rows('mqtt_device');
    expect(found.definition).toEqual({ ...MQTT, discoveryId: 'plug-1', type: 'other', model: null });
  });
});
