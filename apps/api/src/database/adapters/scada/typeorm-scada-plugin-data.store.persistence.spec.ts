import { MqttServer, Resource, ScadaFeed, ScadaPluginData } from '@attraccess/database-entities';
import { ResourceType, ScadaPersonalData, type ScadaPluginDataRecord } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { defaultFeedSettings } from '../../../scada/config/scada-feed-defaults';
import type { ScadaPluginFeedSeen } from '../../../scada/plugin-data/scada-plugin-data-store.port';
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

  const feedStore = () => new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));

  /** An enabled feed of a new MQTT server, set to publish names. */
  async function namedFeed(personalData = ScadaPersonalData.NAME): Promise<number> {
    const { id } = await source.getRepository(MqttServer).save({ name: 'Broker', host: 'broker.invalid', port: 1883 });
    await feedStore().saveSettings(id, { ...defaultFeedSettings(`node-${id}`), enabled: true, personalData }, 'secret');
    return id;
  }

  /** The feed as a plugin's write sees it now; the version stands for the one Attraccess computes. */
  async function seen(id: number, version: string): Promise<ScadaPluginFeedSeen> {
    const feed = await feedStore().find(id);
    if (!feed) throw new Error(`No feed ${id}`);
    const { personalData, personalDataRevision, pseudonymSecret } = feed;
    return { id, version, personalData, personalDataRevision, pseudonymSecret };
  }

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
    const [first, second] = [await namedFeed(), await namedFeed(ScadaPersonalData.PSEUDONYM)];

    await Promise.all([
      one.mergeFeedValues('acme', target, await seen(first, 'a'), { Power: 1 }),
      other.mergeFeedValues('acme', target, await seen(second, 'b'), { Power: 2 }),
    ]);
    await other.mergeFeedValues('acme', target, await seen(first, 'a'), { Temperature: 3 });
    expect((await one.find('acme', target))?.feedValues).toEqual({
      [first]: { version: 'a', values: { Power: 1, Temperature: 3 } },
      [second]: { version: 'b', values: { Power: 2 } },
    });

    await feedStore().saveSettings(
      first,
      { ...defaultFeedSettings(`node-${first}`), enabled: true, personalData: ScadaPersonalData.PSEUDONYM },
      'secret',
    );
    await one.mergeFeedValues('acme', target, await seen(first, 'c'), { Temperature: 4 });
    expect((await one.find('acme', target))?.feedValues[first]).toEqual({ version: 'c', values: { Temperature: 4 } });
  });

  it('stores nothing that was checked against a feed before it changed, was switched off or deleted', async () => {
    const store = newStore();
    const target = { resourceId, deviceKey: null };
    await store.save(record());
    const feeds = feedStore();
    const id = await namedFeed();
    const before = await seen(id, 'old');
    const settings = { ...defaultFeedSettings(`node-${id}`), enabled: true };

    // The setting changes between the check and the write; the plugin has already written for the new version.
    await feeds.saveSettings(id, { ...settings, personalData: ScadaPersonalData.PSEUDONYM }, 'secret');
    await store.mergeFeedValues('acme', target, await seen(id, 'new'), { Power: 1 });
    await store.mergeFeedValues('acme', target, before, { Power: 2 });
    expect((await store.find('acme', target))?.feedValues[id]).toEqual({ version: 'new', values: { Power: 1 } });

    // A new pseudonym secret, the feed switched off, or set to off: a write checked before lands nowhere.
    const current = await seen(id, 'new');
    await feeds.setPseudonymSecret(id, 'regenerated');
    await store.mergeFeedValues('acme', target, current, { Power: 3 });
    await feeds.saveSettings(id, { ...settings, personalData: ScadaPersonalData.OFF }, 'secret');
    await store.mergeFeedValues('acme', target, await seen(id, 'off'), { Power: 4 });
    await feeds.saveSettings(id, { ...settings, enabled: false, personalData: ScadaPersonalData.NAME }, 'secret');
    await store.mergeFeedValues('acme', target, await seen(id, 'disabled'), { Power: 5 });
    expect((await store.find('acme', target))?.feedValues[id]).toEqual({ version: 'new', values: { Power: 1 } });

    const gone = await namedFeed();
    const checked = await seen(gone, 'a');
    await source.getRepository(MqttServer).delete(gone);
    await store.mergeFeedValues('acme', target, checked, { Power: 6 });
    expect(Object.keys((await store.find('acme', target))?.feedValues ?? {})).toEqual([String(id)]);
  });

  it('drops the values of one feed that another version wrote, and keeps those of its present version', async () => {
    const store = newStore();
    const target = { resourceId, deviceKey: null };
    const [kept, dropped] = [await namedFeed(), await namedFeed()];
    await store.save(record());
    await store.save(record({ pluginName: 'other' }));
    await store.mergeFeedValues('acme', target, await seen(kept, 'v1'), { Power: 1 });
    await store.mergeFeedValues('acme', target, await seen(dropped, 'v1'), { Power: 2 });
    await store.mergeFeedValues('other', target, await seen(dropped, 'v2'), { Power: 3 });

    await store.deleteFeedValuesOf({ id: kept, version: 'v1' });
    await store.deleteFeedValuesOf({ id: dropped, version: 'v2' });

    expect((await store.find('acme', target))?.feedValues).toEqual({ [kept]: { version: 'v1', values: { Power: 1 } } });
    expect((await store.find('other', target))?.feedValues).toEqual({
      [dropped]: { version: 'v2', values: { Power: 3 } },
    });
  });

  it('drops the values of a feed whose MQTT server was deleted, and only then', async () => {
    const store = newStore();
    const target = { resourceId, deviceKey: null };
    const [kept, removed] = [await namedFeed(), await namedFeed()];
    await store.save(record());
    for (const id of [kept, removed]) await store.mergeFeedValues('acme', target, await seen(id, 'a'), { Power: id });

    await store.deleteFeedValuesOfDeletedServer(removed);
    expect(Object.keys((await store.find('acme', target))?.feedValues ?? {}).sort()).toEqual(
      [String(kept), String(removed)].sort(),
    );

    await source.getRepository(MqttServer).delete(removed);
    await store.deleteFeedValuesOfDeletedServer(kept);
    await store.deleteFeedValuesOfDeletedServer(removed);
    expect(Object.keys((await store.find('acme', target))?.feedValues ?? {})).toEqual([String(kept)]);
  });

  it('drops what was written for a feed that is gone, and keeps the rest', async () => {
    const store = newStore();
    const [kept, removed] = [await namedFeed(), await namedFeed()];
    const target = { resourceId, deviceKey: null };
    await store.save(record({ values: { Power: 1 } }));
    await store.save(record({ pluginName: 'untouched' }));
    for (const id of [kept, removed]) {
      await store.mergeFeedValues('acme', target, await seen(id, 'a'), { Power: id });
    }

    await source.getRepository(MqttServer).delete(removed);
    await store.deleteFeedValuesWithoutFeed();

    expect(await store.find('acme', target)).toMatchObject({
      values: { Power: 1 },
      feedValues: { [kept]: { version: 'a', values: { Power: kept } } },
    });
    expect(Object.keys((await store.find('acme', target))?.feedValues ?? {})).toEqual([String(kept)]);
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
