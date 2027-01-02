import { HttpDeviceDefinitionSchema } from '@attraccess/application-models';
import { HttpDevice } from '@attraccess/database-entities';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmHttpDeviceStore } from './typeorm-http-device.store';

const definition = HttpDeviceDefinitionSchema.parse({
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

  it('stores the devices in a table of their own', async () => {
    const id = randomUUID();
    await store.create(id, { name: 'Laser', definition });
    const rows = await source.query<{ name: string }[]>('SELECT name FROM http_device WHERE id = $1', [id]);
    expect(rows).toEqual([{ name: 'Laser' }]);
  });
});
