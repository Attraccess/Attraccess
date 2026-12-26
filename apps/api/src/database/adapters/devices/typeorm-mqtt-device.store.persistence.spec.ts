import { MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import { MqttDevice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmMqttDeviceStore } from './typeorm-mqtt-device.store';

const on = (serverId: number) =>
  MqttDeviceDefinitionSchema.parse({
    serverId,
    states: [{ key: 'power', name: 'Power', type: 'number', source: { topic: 'laser/power' } }],
  });
const definition = on(1);

describe('TypeOrmMqttDeviceStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmMqttDeviceStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmMqttDeviceStore(source.getRepository(MqttDevice));
  });

  afterEach(() => closeTestDataSource(source));

  it('keeps a definition as it is and lists the devices by name', async () => {
    const [second, first] = [randomUUID(), randomUUID()];
    const created = await store.create(second, { name: 'Laser', definition });
    expect(created).toMatchObject({ id: second, name: 'Laser', definition, createdAt: expect.any(Date) });
    expect(created).not.toBeInstanceOf(MqttDevice);
    expect(created).not.toHaveProperty('kind');
    await store.create(first, { name: 'Drill', definition });
    expect(await store.find(second)).toEqual(created);
    expect((await store.list()).map(({ name }) => name)).toEqual(['Drill', 'Laser']);
  });

  it('stores the devices in a table of their own', async () => {
    const id = randomUUID();
    await store.create(id, { name: 'Laser', definition });
    const rows = await source.query<{ name: string }[]>('SELECT name FROM mqtt_device WHERE id = $1', [id]);
    expect(rows).toEqual([{ name: 'Laser' }]);
  });

  it('replaces a definition as a whole', async () => {
    const id = randomUUID();
    await store.create(id, { name: 'Laser', definition });
    const changed = { ...definition, states: [] };
    expect(await store.update(id, { name: 'Laser 2', definition: changed })).toMatchObject({ name: 'Laser 2' });
    expect((await store.find(id))?.definition).toEqual(changed);
    expect(await store.update(randomUUID(), { name: 'x', definition })).toBeNull();
  });

  it('remembers beside which device only that one stays, also after it was changed', async () => {
    const [plug, other] = [randomUUID(), randomUUID()];
    await store.create(plug, { name: 'Plug', definition });
    await store.create(other, { name: 'Other', definition });
    await store.setKeptBeside(plug, 'zigbee2mqtt 0x1');
    await store.update(plug, { name: 'Plug 2', definition });
    expect(await store.keptBeside()).toEqual(new Map([[plug, 'zigbee2mqtt 0x1']]));
  });

  it('writes only the picture of only that device', async () => {
    const [plug, other] = [randomUUID(), randomUUID()];
    await store.create(plug, { name: 'Plug', definition });
    await store.create(other, { name: 'Other', definition });
    const picture = { logo: 'zigbee2mqtt' };
    await store.setPicture(plug, picture);
    const changed = (await store.find(plug))?.definition;
    expect(changed).toEqual({ ...definition, picture });
    expect(MqttDeviceDefinitionSchema.parse(changed)).toEqual(changed);
    expect((await store.find(other))?.definition).toEqual(definition);
  });

  it('says whether there was a device, and takes IDs that are no UUID for no device', async () => {
    const id = randomUUID();
    await store.create(id, { name: 'Laser', definition });
    expect(await store.delete(id)).toBe(true);
    expect(await store.delete(id)).toBe(false);
    expect(await store.find(id)).toBeNull();
    expect(await store.find('not-a-uuid')).toBeNull();
    expect(await store.update('not-a-uuid', { name: 'x', definition })).toBeNull();
    expect(await store.delete('not-a-uuid')).toBe(false);
  });

  it('finds the devices on one server by what the definition says, by name', async () => {
    const [laser, drill] = [randomUUID(), randomUUID()];
    await store.create(laser, { name: 'Laser', definition: on(7) });
    await store.create(drill, { name: 'Drill', definition: on(7) });
    await store.create(randomUUID(), { name: 'Other server', definition: on(70) });
    await store.create(randomUUID(), { name: 'First server', definition: on(1) });
    expect(await store.findOnServer(7)).toEqual([
      { id: drill, name: 'Drill' },
      { id: laser, name: 'Laser' },
    ]);
    expect(await store.findOnServer(2)).toEqual([]);
  });
});
