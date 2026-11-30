import type { ScadaMetricValue, ScadaPluginDataRecord } from '@attraccess/application-models';
import {
  PLUGIN_SCADA_LIMITS,
  type PluginScadaFeed,
  type PluginScadaMetricDefinition,
} from '@attraccess/plugins-backend-sdk';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createPluginScadaContext, retirePluginScada, unretirePluginScada } from './plugin-scada-context';
import { ScadaPluginDataChangedEvent } from './scada-plugin-data-changed.event';
import type { ScadaPluginDataStore, ScadaPluginDataTarget } from './scada-plugin-data-store.port';
import type { ScadaPluginFeeds } from './scada-plugin-feeds';

const keyOf = (plugin: string, target: ScadaPluginDataTarget) => `${plugin}|${target.resourceId}|${target.deviceKey}`;

function fakeStore(existingResources: number[] = [1]) {
  const records = new Map<string, ScadaPluginDataRecord>();
  const store: ScadaPluginDataStore = {
    list: async (filter = {}) =>
      [...records.values()].filter((record) => !filter.pluginName || record.pluginName === filter.pluginName),
    find: async (plugin, target) => structuredClone(records.get(keyOf(plugin, target)) ?? null),
    countTargets: async (plugin) => [...records.values()].filter((record) => record.pluginName === plugin).length,
    save: async (record) => {
      if (record.resourceId !== null && !existingResources.includes(record.resourceId)) return false;
      records.set(keyOf(record.pluginName, record), structuredClone(record));
      return true;
    },
    mergeValues: async (plugin, target, values: Record<string, ScadaMetricValue>) => {
      Object.assign(records.get(keyOf(plugin, target))?.values ?? {}, values);
    },
    mergeFeedValues: async (plugin, target, feed, values: Record<string, ScadaMetricValue>) => {
      const record = records.get(keyOf(plugin, target));
      if (!record) return;
      const written = record.feedValues[feed.id];
      const before = written?.version === feed.version ? written.values : {};
      record.feedValues[feed.id] = { version: feed.version, values: { ...before, ...values } };
    },
    resourceExists: async (id) => existingResources.includes(id),
    contributors: async () => [],
    delete: async (plugin, target) => records.delete(keyOf(plugin, target)),
    deleteAllOfPlugin: async () => undefined,
    deleteAllOfResource: async () => undefined,
    deleteFeedValuesOf: async () => undefined,
    deleteFeedValuesOfDeletedServer: async () => undefined,
    deleteFeedValuesWithoutFeed: async () => undefined,
  };
  return { store, records };
}

const metric = (name: string, type: PluginScadaMetricDefinition['type'] = 'Boolean'): PluginScadaMetricDefinition => ({
  name,
  type,
  personal: false,
  description: { en: 'Something', de: 'Etwas' },
});

const noFeeds = {} as ScadaPluginFeeds;

const feed = (id: number, personalData: PluginScadaFeed['personalData'], version = 'v1'): PluginScadaFeed => ({
  id,
  personalData,
  version,
});

function setUp(enabled: PluginScadaFeed[] = []) {
  const { store, records } = fakeStore();
  const events = new EventEmitter2();
  const changes: ScadaPluginDataChangedEvent[] = [];
  events.on(ScadaPluginDataChangedEvent.EVENT_NAME, (event) => changes.push(event));
  const watchers = new Set<(feeds: PluginScadaFeed[]) => unknown>();
  const feeds = {
    current: async (ref: PluginScadaFeed) => {
      const found = enabled.find((entry) => entry.id === ref.id && entry.version === ref.version);
      return found ? { ...found, personalDataRevision: 0, pseudonymSecret: 'secret' } : null;
    },
    list: async () => enabled,
    pseudonym: async () => 'code',
    watch: (_plugin: string, listener: (feeds: PluginScadaFeed[]) => unknown) => {
      watchers.add(listener);
      return () => void watchers.delete(listener);
    },
  } as unknown as ScadaPluginFeeds;
  const scada = createPluginScadaContext('acme', () => ({ store, events, feeds }));
  return { scada, records, changes, store, events, watchers };
}

describe('context.scada', () => {
  it.each(['State/Status', 'Plugins/other/Value', 'session/User', 'Info/Name', 'bdSeq', 'Node Control/Rebirth'])(
    'refuses the core or foreign name %s on a resource',
    async (name) => {
      await expect(setUp().scada.define({ target: { resourceId: 1 }, metrics: [metric(name)] })).rejects.toThrow(
        /reserved/,
      );
    },
  );

  it('lets a plugin device name itself but not take Sparkplug or plugin namespaces', async () => {
    const { scada } = setUp();
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('Info/Name', 'String'), metric('Online')] });
    for (const name of ['Plugins/x/y', 'Node Control/Reboot', 'bdSeq']) {
      await expect(scada.define({ target: { deviceKey: 'a' }, metrics: [metric(name)] })).rejects.toThrow(/reserved/);
    }
  });

  it.each([
    [[metric('a/')]],
    [[metric('/a')]],
    [[metric('a+b')]],
    [[metric('x'.repeat(129))]],
    [[metric('a'), metric('a')]],
    [[metric('a', 'Float' as never)]],
    [[{ ...metric('a'), personal: undefined as never }]],
    [[{ ...metric('a'), description: { en: 'only english' } as never }]],
    [[]],
  ])('refuses an invalid definition %#', async (metrics) => {
    await expect(setUp().scada.define({ target: { deviceKey: 'a' }, metrics })).rejects.toThrow();
  });

  it.each([{ deviceKey: 'a/b' }, { deviceKey: '' }, { resourceId: 0 }, { resourceId: 1, deviceKey: 'a' }, {}])(
    'refuses the target %j',
    async (target) => {
      await expect(setUp().scada.define({ target: target as never, metrics: [metric('a')] })).rejects.toThrow(/target/);
    },
  );

  it.each([
    ['Boolean', 1],
    ['Int32', 2 ** 31],
    ['Int64', 1.5],
    ['UInt64', -1],
    ['Double', Number.NaN],
    ['String', 5],
    ['DateTime', 'yesterday'],
  ] as const)('refuses a wrong %s value', async (type, value) => {
    const { scada } = setUp();
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('v', type)] });
    await expect(scada.set({ deviceKey: 'a' }, { v: value as never })).rejects.toThrow(type);
  });

  it('stores values, converts dates, and announces only real changes', async () => {
    const { scada, records, changes } = setUp();
    const target = { resourceId: 1 };
    const metrics = [metric('On'), metric('Since', 'DateTime')];
    await scada.define({ target, metrics });
    await scada.set(target, { On: true, Since: new Date(5000) });
    await scada.set(target, { On: true });
    await scada.define({ target, metrics });
    expect([...records.values()][0].values).toEqual({ On: true, Since: 5000 });
    expect(changes.map((change) => change.resourceId)).toEqual([1, 1]);
    await expect(scada.set(target, { Other: 1 })).rejects.toThrow(/not declared/);
  });

  it('announces a change everywhere when a target gains or loses personal metrics', async () => {
    const { scada, changes } = setUp();
    const target = { resourceId: 1 };
    await scada.define({ target, metrics: [metric('On')] });
    await scada.define({ target, metrics: [metric('On'), { ...metric('Holder', 'String'), personal: true }] });
    await scada.define({
      target,
      metrics: [metric('On'), { ...metric('Holder', 'String'), personal: true }, metric('B')],
    });
    await scada.remove(target);
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('On')] });
    await scada.remove({ deviceKey: 'a' });
    expect(changes.map((change) => change.everywhere)).toEqual([false, true, false, true, false, false]);
  });

  it('keeps the values of metrics a new definition keeps', async () => {
    const { scada, records } = setUp();
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('a'), metric('b')] });
    await scada.set({ deviceKey: 'a' }, { a: true, b: true });
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('a'), metric('b', 'String')] });
    expect([...records.values()][0].values).toEqual({ a: true });
    expect(await scada.list()).toEqual([{ deviceKey: 'a' }]);
    await scada.remove({ deviceKey: 'a' });
    expect(await scada.list()).toEqual([]);
  });

  const holder = { ...metric('Holder', 'String'), personal: true };

  it('takes a personal value per feed only, and any other value for all feeds only', async () => {
    const { scada } = setUp([feed(1, 'name')]);
    const target = { deviceKey: 'a' };
    await scada.define({ target, metrics: [metric('On'), holder] });
    await expect(scada.set(target, { Holder: 'Ada' })).rejects.toThrow(/personal.*setPersonal/);
    await expect(scada.setPersonal(feed(1, 'name'), target, { On: true })).rejects.toThrow(/not personal/);
    await expect(scada.setPersonal(feed(1, 'name'), target, { Holder: 5 })).rejects.toThrow('String');
    await expect(scada.setPersonal({ id: 1 } as PluginScadaFeed, target, { Holder: 'Ada' })).rejects.toThrow(/feed/);
    await expect(scada.pseudonym(feed(1, 'pseudonym'), 0)).rejects.toThrow(/user id/);
  });

  it('stores a personal value for its feed, and nothing for a feed that is off or has changed', async () => {
    const { scada, records, changes } = setUp([feed(1, 'name'), feed(2, 'pseudonym'), feed(3, 'off')]);
    const target = { deviceKey: 'a' };
    await scada.define({ target, metrics: [metric('On'), holder] });
    await scada.set(target, { On: true });
    changes.length = 0;

    await scada.setPersonal(feed(1, 'name'), target, { Holder: 'Ada' });
    await scada.setPersonal(feed(1, 'name'), target, { Holder: 'Ada' });
    await scada.setPersonal(feed(2, 'pseudonym'), target, { Holder: '3f9a' });
    await scada.setPersonal(feed(3, 'off'), target, { Holder: 'Ada' });
    await scada.setPersonal(feed(2, 'name', 'earlier'), target, { Holder: 'Ada' });

    const [record] = records.values();
    // A personal write leaves the shared values alone.
    expect(record.values).toEqual({ On: true });
    expect(record.feedValues).toEqual({
      1: { version: 'v1', values: { Holder: 'Ada' } },
      2: { version: 'v1', values: { Holder: '3f9a' } },
    });
    expect(changes).toHaveLength(2);
  });

  it('drops the stored values of a metric that becomes personal or stops being so', async () => {
    const { scada, records } = setUp([feed(1, 'name')]);
    const target = { deviceKey: 'a' };
    const label = metric('Label', 'String');
    await scada.define({ target, metrics: [label, holder] });
    await scada.set(target, { Label: 'shared' });
    await scada.setPersonal(feed(1, 'name'), target, { Holder: 'Ada' });
    await scada.define({
      target,
      metrics: [
        { ...label, personal: true },
        { ...holder, personal: false },
      ],
    });

    const [record] = records.values();
    expect(record.values).toEqual({});
    expect(record.feedValues).toEqual({ 1: { version: 'v1', values: {} } });
  });

  it('skips a resource that does not exist, and asks for define before set', async () => {
    const { scada, records } = setUp();
    await scada.define({ target: { resourceId: 99 }, metrics: [metric('a')] });
    await scada.set({ resourceId: 99 }, { a: true });
    expect(records.size).toBe(0);
    await expect(scada.set({ deviceKey: 'undeclared' }, { a: true })).rejects.toThrow(/define/);
  });

  it('keeps plugins apart', async () => {
    const { scada, store, events, records } = setUp();
    const other = createPluginScadaContext('intruder', () => ({ store, events, feeds: noFeeds }));
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('a')] });
    await other.remove({ deviceKey: 'a' });
    await expect(other.set({ deviceKey: 'a' }, { a: true })).rejects.toThrow(/define/);
    expect(await other.list()).toEqual([]);
    expect(records.size).toBe(1);
  });

  it('refuses a new target beyond the limit, but lets the plugin redeclare the ones it has', async () => {
    const { scada, store, events, records } = setUp();
    for (let key = 0; key < PLUGIN_SCADA_LIMITS.targetsPerPlugin; key++) {
      await scada.define({ target: { deviceKey: `d${key}` }, metrics: [metric('a')] });
    }

    await expect(scada.define({ target: { deviceKey: 'one-more' }, metrics: [metric('a')] })).rejects.toThrow(
      /at most 1000 targets/,
    );
    await expect(scada.define({ target: { resourceId: 1 }, metrics: [metric('a')] })).rejects.toThrow(/at most/);
    await scada.define({ target: { deviceKey: 'd0' }, metrics: [metric('a'), metric('b')] });
    expect(records.get(keyOf('acme', { resourceId: null, deviceKey: 'd0' }))?.metrics).toHaveLength(2);
    // The limit is per plugin.
    await createPluginScadaContext('other', () => ({ store, events, feeds: noFeeds })).define({
      target: { deviceKey: 'one-more' },
      metrics: [metric('a')],
    });
    expect(records.size).toBe(PLUGIN_SCADA_LIMITS.targetsPerPlugin + 1);
  });

  it('ignores an uninstalled plugin', async () => {
    const { scada, records } = setUp();
    retirePluginScada('acme');
    await scada.define({ target: { deviceKey: 'a' }, metrics: [metric('a')] });
    unretirePluginScada('acme');
    expect(records.size).toBe(0);
  });

  it('shows an uninstalled plugin no feed and no code, and lets its feed listener go', async () => {
    const { scada, watchers } = setUp([feed(1, 'pseudonym')]);
    const listener = jest.fn();
    scada.watchFeeds(listener);
    await [...watchers][0]([feed(1, 'pseudonym')]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(await scada.feeds()).toHaveLength(1);
    expect(await scada.pseudonym(feed(1, 'pseudonym'), 7)).toBe('code');

    retirePluginScada('acme');
    try {
      expect(await scada.feeds()).toEqual([]);
      expect(await scada.pseudonym(feed(1, 'pseudonym'), 7)).toBeNull();
      await [...watchers][0]([feed(1, 'name')]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(watchers.size).toBe(0);
    } finally {
      unretirePluginScada('acme');
    }
  });
});
