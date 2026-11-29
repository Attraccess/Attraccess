import { MqttServer, Resource, ScadaFeed, ScadaPluginData } from '@attraccess/database-entities';
import { ResourceType, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { defaultFeedSettings } from '../../../scada/config/scada-feed-defaults';
import { TypeOrmScadaFeedStore } from './typeorm-scada-feed.store';
import { TypeOrmScadaPluginDataStore } from './typeorm-scada-plugin-data.store';

describe('TypeOrmScadaPluginDataStore on real PostgreSQL', () => {
  let source: DataSource;
  let resourceId: number;

  const newStore = () =>
    new TypeOrmScadaPluginDataStore(source.getRepository(ScadaPluginData), source.getRepository(Resource));

  const metric = (name: string, personal = false) => ({
    name,
    type: 'Double' as const,
    description: { en: name, de: name },
    personal,
  });

  const record = (changes: Partial<ScadaPluginDataRecord> = {}): ScadaPluginDataRecord => ({
    pluginName: 'acme',
    resourceId,
    deviceKey: null,
    metrics: [metric('Power'), metric('Temperature')],
    values: {},
    feedValues: {},
    ...changes,
  });

  beforeEach(async () => {
    source = await createTestDataSource();
    resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
  });

  afterEach(() => closeTestDataSource(source));

  it('keeps the values of two instances that write different metrics at once', async () => {
    const [one, other] = [newStore(), newStore()];
    const target = { resourceId, deviceKey: null };
    expect(await one.save(record({ values: { Power: 1 } }))).toBe(true);

    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        i % 2 ? one.mergeValues('acme', target, { Power: i }) : other.mergeValues('acme', target, { Temperature: i }),
      ),
    );
    await other.mergeValues('acme', target, { Temperature: 21.5 });

    const stored = await one.find('acme', target);
    expect(Object.keys(stored?.values ?? {}).sort()).toEqual(['Power', 'Temperature']);
    expect(stored?.values.Temperature).toBe(21.5);
    expect(typeof stored?.values.Power).toBe('number');
  });

  it('keeps a device and a resource of one plugin, and the same target of two plugins, apart', async () => {
    const store = newStore();
    await store.save(record({ values: { Power: 1 } }));
    await store.save(record({ resourceId: null, deviceKey: 'press-1', values: { Power: 2 } }));
    await store.save(record({ pluginName: 'other', values: { Power: 3 } }));

    expect((await store.find('acme', { resourceId, deviceKey: null }))?.values).toEqual({ Power: 1 });
    expect((await store.find('acme', { resourceId: null, deviceKey: 'press-1' }))?.values).toEqual({ Power: 2 });
    expect((await store.list({ devicesOnly: true })).map((row) => row.deviceKey)).toEqual(['press-1']);
    expect((await store.list({ resourceIds: [resourceId] })).map((row) => row.pluginName)).toEqual(['acme', 'other']);
    expect(await store.list({ resourceIds: [] })).toEqual([]);
    expect([
      await store.countTargets('acme'),
      await store.countTargets('other'),
      await store.countTargets('x'),
    ]).toEqual([2, 1, 0]);
  });

  it('replaces a record on a second save', async () => {
    const store = newStore();
    await store.save(record({ values: { Power: 1 } }));
    await store.save(record({ metrics: [metric('Power')], values: {} }));

    expect(await store.list()).toEqual([record({ metrics: [metric('Power')], values: {} })]);
  });

  it('keeps what was written for each feed apart, and drops what an earlier version of a feed had', async () => {
    const [one, other] = [newStore(), newStore()];
    const target = { resourceId, deviceKey: null };
    await one.save(record());

    await Promise.all([
      one.mergeFeedValues('acme', target, { id: 1, version: 'a' }, { Power: 1 }),
      other.mergeFeedValues('acme', target, { id: 2, version: 'b' }, { Power: 2 }),
    ]);
    await other.mergeFeedValues('acme', target, { id: 1, version: 'a' }, { Temperature: 3 });
    expect((await one.find('acme', target))?.feedValues).toEqual({
      1: { version: 'a', values: { Power: 1, Temperature: 3 } },
      2: { version: 'b', values: { Power: 2 } },
    });

    await one.mergeFeedValues('acme', target, { id: 1, version: 'c' }, { Temperature: 4 });
    expect((await one.find('acme', target))?.feedValues[1]).toEqual({ version: 'c', values: { Temperature: 4 } });
  });

  it('drops what was written for a feed that is gone, and keeps the rest', async () => {
    const store = newStore();
    const feeds = new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));
    const servers = source.getRepository(MqttServer);
    const [kept, removed] = await servers.save(
      ['kept', 'removed'].map((name) => ({ name, host: 'broker.invalid', port: 1883 })),
    );
    for (const server of [kept, removed]) {
      await feeds.saveSettings(server.id, defaultFeedSettings(`node-${server.id}`), 'secret');
    }
    const target = { resourceId, deviceKey: null };
    await store.save(record({ values: { Power: 1 } }));
    await store.save(record({ pluginName: 'untouched' }));
    for (const server of [kept, removed]) {
      await store.mergeFeedValues('acme', target, { id: server.id, version: 'a' }, { Power: server.id });
    }

    await servers.delete(removed.id);
    await store.deleteFeedValuesWithoutFeed();

    expect(await store.find('acme', target)).toMatchObject({
      values: { Power: 1 },
      feedValues: { [kept.id]: { version: 'a', values: { Power: kept.id } } },
    });
    expect(Object.keys((await store.find('acme', target))?.feedValues ?? {})).toEqual([String(kept.id)]);
    expect((await store.find('untouched', target))?.feedValues).toEqual({});
  });

  it('saves nothing for an unknown or deleted resource', async () => {
    const store = newStore();
    expect(await store.save(record({ resourceId: 999_999 }))).toBe(false);
    await source.getRepository(Resource).softDelete(resourceId);
    expect(await store.resourceExists(resourceId)).toBe(false);
    expect(await store.save(record())).toBe(false);
    expect(await store.list()).toEqual([]);
  });

  it('lists each contributing plugin once, and whether any of its metrics are personal', async () => {
    const store = newStore();
    expect(await store.contributors()).toEqual([]);
    await store.save(record({ pluginName: 'zeta' }));
    await store.save(record({ pluginName: 'acme', metrics: [metric('Power')] }));
    await store.save(
      record({ pluginName: 'acme', resourceId: null, deviceKey: 'badge', metrics: [metric('User', true)] }),
    );

    expect(await store.contributors()).toEqual([
      { pluginName: 'acme', hasPersonalMetrics: true },
      { pluginName: 'zeta', hasPersonalMetrics: false },
    ]);
  });

  it('deletes one target, everything of a plugin, and everything on a resource', async () => {
    const store = newStore();
    await store.save(record());
    await store.save(record({ resourceId: null, deviceKey: 'press-1' }));
    await store.save(record({ pluginName: 'other' }));

    expect(await store.delete('acme', { resourceId: null, deviceKey: 'press-1' })).toBe(true);
    expect(await store.delete('acme', { resourceId: null, deviceKey: 'press-1' })).toBe(false);
    await store.deleteAllOfResource(resourceId);
    expect(await store.list()).toEqual([]);

    await store.save(record());
    await store.save(record({ resourceId: null, deviceKey: 'press-1' }));
    await store.save(record({ pluginName: 'other' }));
    await store.deleteAllOfPlugin('acme');
    expect((await store.list()).map((row) => row.pluginName)).toEqual(['other']);
  });
});
