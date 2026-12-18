import { HttpDeviceDefinitionSchema } from '@attraccess/application-models';
import { HttpDevice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmHttpDeviceStore } from './typeorm-http-device.store';

const definition = HttpDeviceDefinitionSchema.parse({
  type: 'plug',
  connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }],
  states: [{ key: 'power', name: 'Power', type: 'number', source: { connectionId: 'web', path: '/' } }],
});

describe('TypeOrmHttpDeviceStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmHttpDeviceStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmHttpDeviceStore(source.getRepository(HttpDevice));
  });

  afterEach(() => closeTestDataSource(source));

  it('keeps a definition as it is and lists the devices by name', async () => {
    const [second, first] = [randomUUID(), randomUUID()];
    const created = await store.create(second, { name: 'Laser', definition });
    expect(created).toMatchObject({ id: second, name: 'Laser', definition, createdAt: expect.any(Date) });
    expect(created).not.toBeInstanceOf(HttpDevice);
    expect(created).not.toHaveProperty('kind');
    await store.create(first, { name: 'Drill', definition });
    expect(await store.find(second)).toEqual(created);
    expect((await store.list()).map(({ name }) => name)).toEqual(['Drill', 'Laser']);
  });

  it('stores the devices in a table of their own', async () => {
    const id = randomUUID();
    await store.create(id, { name: 'Laser', definition });
    const rows = await source.query<{ name: string }[]>('SELECT name FROM http_device WHERE id = $1', [id]);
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
});
