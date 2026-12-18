import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { CustomDevice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmCustomDeviceStore } from './typeorm-custom-device.store';

const definition = CustomDeviceDefinitionSchema.parse({
  type: 'plug',
  connections: [{ id: 'web', kind: 'http', baseUrl: 'http://10.0.0.5' }],
  states: [{ key: 'power', name: 'Power', type: 'number', source: { kind: 'http', connectionId: 'web', path: '/' } }],
});

describe('TypeOrmCustomDeviceStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmCustomDeviceStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmCustomDeviceStore(source.getRepository(CustomDevice));
  });

  afterEach(() => closeTestDataSource(source));

  it('keeps a definition as it is and lists the devices by name', async () => {
    const [second, first] = [randomUUID(), randomUUID()];
    const created = await store.create(second, { kind: 'http', name: 'Laser', definition });
    expect(created).toMatchObject({ id: second, kind: 'http', name: 'Laser', definition, createdAt: expect.any(Date) });
    expect(created).not.toBeInstanceOf(CustomDevice);
    await store.create(first, { kind: 'http', name: 'Drill', definition });
    expect(await store.find(second)).toEqual(created);
    expect((await store.list()).map(({ name }) => name)).toEqual(['Drill', 'Laser']);
  });

  it('lists only the devices of one kind when asked for a kind', async () => {
    await store.create(randomUUID(), { kind: 'mqtt', name: 'Plug', definition });
    await store.create(randomUUID(), { kind: 'http', name: 'Meter', definition });
    await store.create(randomUUID(), { kind: 'http', name: 'Laser', definition });
    expect((await store.list('http')).map(({ name }) => name)).toEqual(['Laser', 'Meter']);
    expect((await store.list('mqtt')).map(({ name }) => name)).toEqual(['Plug']);
    expect(await store.list()).toHaveLength(3);
  });

  it('replaces a definition as a whole', async () => {
    const id = randomUUID();
    await store.create(id, { kind: 'http', name: 'Laser', definition });
    const changed = { ...definition, states: [] };
    expect(await store.update(id, { kind: 'http', name: 'Laser 2', definition: changed })).toMatchObject({
      name: 'Laser 2',
    });
    expect((await store.find(id))?.definition).toEqual(changed);
    expect(await store.update(randomUUID(), { kind: 'http', name: 'x', definition })).toBeNull();
  });

  it('says whether there was a device, also for IDs of another kind', async () => {
    const id = randomUUID();
    await store.create(id, { kind: 'http', name: 'Laser', definition });
    expect(await store.delete(id)).toBe(true);
    expect(await store.delete(id)).toBe(false);
    expect(await store.find(id)).toBeNull();
    expect(await store.find('not-a-uuid')).toBeNull();
    expect(await store.update('not-a-uuid', { kind: 'http', name: 'x', definition })).toBeNull();
    expect(await store.delete('not-a-uuid')).toBe(false);
  });
});
