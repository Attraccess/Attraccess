import { Logger } from '@nestjs/common';
import type { ScadaPluginDataRecord } from '@attraccess/application-models';
import { licenseStub } from '../../license/license-stub.test-fixture';
import { ScadaSnapshotService } from './scada-snapshot.service';
import { options, resourceRow } from './resource-metrics.test-fixture';
import type { ScadaReaderRow, ScadaResourceRow, ScadaSnapshotStore } from './scada-snapshot-store.port';
import { emptyDirty } from './scada-snapshot.types';

const settings = { ...options(), pseudonymSecret: 'secret' };

const inUse = (id: number): ScadaResourceRow =>
  resourceRow({
    id,
    activeSessions: [
      {
        id: id * 10,
        usageId: id * 10,
        earlierConsumption: {},
        userId: null,
        startTime: new Date(0),
        projectId: null,
        projectName: null,
        supervised: false,
      },
    ],
    meters: [{ id: 1, name: 'Energy', lifetimeValue: '0', observedAt: null }],
  });

const device = (pluginName: string, deviceKey: string): ScadaPluginDataRecord => ({
  pluginName,
  resourceId: null,
  deviceKey,
  metrics: [{ name: 'Online', type: 'Boolean', personal: false, description: { en: 'a', de: 'a' } }],
  values: { Online: true },
  feedValues: {},
});

function setUp(
  world: {
    rows?: ScadaResourceRow[];
    readers?: ScadaReaderRow[];
    plugins?: ScadaPluginDataRecord[];
    getLive?: (resourceId: number) => Promise<unknown>;
  } = {},
) {
  const store = {
    resources: jest.fn(async (ids?: number[]) => (world.rows ?? []).filter((row) => !ids || ids.includes(row.id))),
    readers: jest.fn(async () => world.readers ?? []),
    stats: jest.fn(async () => ({ resources: 0, resourcesInUse: 0, activeSessions: 0 })),
    userNames: jest.fn(async () => new Map()),
  } satisfies ScadaSnapshotStore;
  const plugins = world.plugins ?? [];
  const license = licenseStub();
  const service = new ScadaSnapshotService(
    store,
    { list: async () => [], totals: async () => ({ granted: 0, denied: 0 }) } as never,
    {
      list: async (filter: { devicesOnly?: boolean } = {}) =>
        plugins.filter((record) => !filter.devicesOnly || record.resourceId === null),
    } as never,
    { names: () => new Set(plugins.map((record) => record.pluginName)) },
    { getLive: world.getLive ?? (async () => ({ meters: [] })) } as never,
    { presence: { holders: async () => [] } } as never,
    { getUrl: async () => 'https://attraccess.example' } as never,
    { get: () => ({ VERSION: '1.0.0' }) } as never,
    license.service,
  );
  return { source: service.source(settings), store, license };
}

describe('ScadaSnapshotService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads the live consumption of resources in use a few at a time, not one after the other', async () => {
    let running = 0;
    let most = 0;
    const getLive = async (resourceId: number) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return { meters: [{ id: 1, sessions: [{ usageId: resourceId * 10, latestValue: String(resourceId) }] }] };
    };
    const rows = Array.from({ length: 20 }, (_, index) => inUse(index + 1));

    const snapshot = await setUp({ rows, getLive }).source.full();

    expect(most).toBe(8);
    for (const row of rows) {
      expect(snapshot.devices.get(`resource-${row.id}`)?.get('Meter/1/SessionConsumption')?.value).toBe(row.id);
    }
  });

  it('keeps the other resources when the consumption of one cannot be read', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const getLive = async (resourceId: number) => {
      if (resourceId === 1) throw new Error('gone');
      return { meters: [{ id: 1, sessions: [{ usageId: resourceId * 10, latestValue: '5' }] }] };
    };

    const snapshot = await setUp({ rows: [inUse(1), inUse(2)], getLive }).source.full();

    expect(snapshot.devices.get('resource-1')?.get('Meter/1/SessionConsumption')?.value).toBeNull();
    expect(snapshot.devices.get('resource-2')?.get('Meter/1/SessionConsumption')?.value).toBe(5);
  });

  it('adds what the parts before a project switch consumed to the running part of a split session', async () => {
    const [session] = inUse(1).activeSessions;
    const split = resourceRow({
      ...inUse(1),
      activeSessions: [{ ...session, id: 10, usageId: 13, earlierConsumption: { 1: '3000000000' } }],
    });
    const consumption = async (usageId: number) =>
      (
        await setUp({
          rows: [split],
          getLive: async () => ({ meters: [{ id: 1, sessions: [{ usageId, latestValue: '1.5' }] }] }),
        }).source.full()
      ).devices
        .get('resource-1')
        ?.get('Meter/1/SessionConsumption')?.value;

    expect(await consumption(13)).toBe(4.5);
    // The live reading of another record (here the session's first one) is not this session's.
    expect(await consumption(10)).toBeNull();
  });

  it('reads the readers once for a partial snapshot after a reader went online', async () => {
    const readers: ScadaReaderRow[] = [
      { kind: 'attractap', id: 3, name: 'Door', lastConnection: null, firmwareVersion: null, resourceIds: [2] },
    ];
    const { source, store } = setUp({ rows: [resourceRow({ id: 1 }), resourceRow({ id: 2 })], readers });

    const snapshot = await source.partial({ ...emptyDirty(), readerIds: new Set([3]) });

    expect(store.readers).toHaveBeenCalledTimes(1);
    expect(store.resources).toHaveBeenCalledWith([2]);
    expect(snapshot.devices.has('reader-3')).toBe(true);
  });

  it('publishes no device two plugins arrive at, and warns about it once', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { source } = setUp({
      plugins: [device('wago', 'cc100-7'), device('wago-cc100', '7'), device('acme', 'press')],
    });

    const first = await source.full();
    await source.partial({ ...emptyDirty(), pluginDevices: true });

    expect([...first.devices.keys()]).toEqual(['plugin-acme-press']);
    expect(first.completePrefixes).toContain('plugin-');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('wago, wago-cc100');
  });

  it('lets a plugin that is off by default block no other plugin device', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const personal = device('wago-cc100', '7');
    personal.metrics = [{ ...personal.metrics[0], personal: true }];
    const { source } = setUp({ plugins: [device('wago', 'cc100-7'), personal] });

    const snapshot = await source.full();

    expect([...snapshot.devices.keys()]).toEqual(['plugin-wago-cc100-7']);
    expect(warn).not.toHaveBeenCalled();
  });

  describe('maintenance', () => {
    const maintained = () =>
      resourceRow({
        id: 1,
        maintenance: { reason: 'Broken belt', since: new Date('2026-01-01T10:00:00Z'), scheduled: true },
        openMaintenanceRequests: 2,
      });
    const metrics = async ({ source }: ReturnType<typeof setUp>) => {
      const resource = (await source.partial({ ...emptyDirty(), resourceIds: new Set([1]) })).devices.get('resource-1');
      const names = ['State/InMaintenance', 'Maintenance/Active', 'Maintenance/Reason', 'Maintenance/OpenRequests'];
      return names.map((name) => resource?.get(name)?.value);
    };

    it('is published while the module is there, hidden while it is missing, and back afterwards', async () => {
      // The row is read anew each time, as from the database.
      const world = setUp({ rows: [] });
      world.store.resources.mockImplementation(async () => [maintained()]);
      const shown = [true, true, 'Broken belt', 2];
      expect(await metrics(world)).toEqual(shown);

      world.license.missing.add('maintenance');
      expect(await metrics(world)).toEqual([false, false, '', 0]);

      world.license.missing.clear();
      expect(await metrics(world)).toEqual(shown);
    });

    it('fails the snapshot instead of hiding it when the license check itself fails', async () => {
      const world = setUp({ rows: [maintained()] });
      world.license.failure = new Error('database is away');
      await expect(world.source.full()).rejects.toThrow('database is away');
    });
  });
});
