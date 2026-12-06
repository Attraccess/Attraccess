import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PluginDataRecord, PluginDataStore, PluginOwnedRowCounts } from './persistence/plugin-data-store.port';
import { PluginDataService } from './plugin-data.service';
import { PluginService } from './plugin.service';
import { legacyPluginIdsOf, pluginIdOf } from './runtime/plugin-identity';
import { clearRemovedPlugins, markPluginRemoved } from './runtime/removed-plugins';

const PROTECTION = { reason: { en: 'Devices leave the fabric.', de: 'Geräte verlassen die Fabric.' } };

/** The host's records and rows, in memory. */
function fakeStore(records: PluginDataRecord[], rows: Record<string, PluginOwnedRowCounts> = {}) {
  const state = { records: [...records], dropped: [] as string[] };
  const store: jest.Mocked<PluginDataStore> = {
    listRecords: jest.fn(async () => state.records),
    findRecord: jest.fn(async (name) => state.records.find((record) => record.pluginName === name) ?? null),
    recordLegacyIds: jest.fn(),
    moveIdentity: jest.fn(),
    countRowsByPluginId: jest.fn(async () => new Map(Object.entries(rows))),
    dropRecordedStorage: jest.fn(async (name, isOwnTable) => {
      const record = state.records.find((candidate) => candidate.pluginName === name) as PluginDataRecord;
      const dropped = record.tables.filter(isOwnTable);
      state.dropped.push(...dropped);
      return { dropped, skipped: record.tables.filter((table) => !isOwnTable(table)) };
    }),
    deleteRecord: jest.fn(async (name) => {
      state.records = state.records.filter((record) => record.pluginName !== name);
    }),
  };
  return { store, state };
}

const record = (pluginName: string, overrides: Partial<PluginDataRecord> = {}): PluginDataRecord => ({
  pluginName,
  namespace: pluginName.replace(/-/g, '_'),
  legacyNamespace: null,
  tables: [`plugin_${pluginName.replace(/-/g, '_')}_items`],
  storageRecorded: true,
  protection: null,
  legacyPluginIds: [],
  ...overrides,
});

describe('PluginDataService', () => {
  const fixture = registerPluginServiceFixture();
  const readers = { deleteAllForPlugin: jest.fn().mockResolvedValue(undefined) };
  const ble = { deleteAllForPlugin: jest.fn().mockResolvedValue(undefined) };
  const serviceWith = (store: PluginDataStore) => new PluginDataService(readers as never, ble as never, store);

  beforeEach(() => {
    readers.deleteAllForPlugin.mockClear().mockResolvedValue(undefined);
    ble.deleteAllForPlugin.mockClear().mockResolvedValue(undefined);
  });

  const install = (name: string, folder = name, manifest: Record<string, unknown> = {}) => {
    fixture.writePlugin(fixture.root, folder, { ...fixture.VALID_MANIFEST, name, ...manifest });
    PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
  };
  const manifestOf = (folder: string) =>
    PluginService.getDiscoveredPlugins().find((manifest) => manifest.pluginDirectory === folder) as never;

  describe('summaryOf', () => {
    it('sums the tables and the rows under every id the plugin had', async () => {
      install('demo', 'demo-folder');
      const legacyId = legacyPluginIdsOf({ name: 'demo', pluginDirectory: 'demo-folder' })[0];
      const { store } = fakeStore([record('demo', { protection: PROTECTION })], {
        [pluginIdOf('demo')]: { readers: 1, bleEndpoints: 2 },
        [legacyId]: { readers: 1, bleEndpoints: 0 },
      });

      expect(await serviceWith(store).summaryOf(manifestOf('demo-folder'))).toEqual({
        pluginName: 'demo',
        pluginId: pluginIdOf('demo'),
        installed: true,
        tables: ['plugin_demo_items'],
        readers: 2,
        bleEndpoints: 2,
        hasData: true,
        protected: true,
        protectionReason: PROTECTION.reason,
        storageUnknown: false,
      });
    });

    it('protects nothing when the plugin keeps no tables', async () => {
      install('demo');
      const { store } = fakeStore([record('demo', { protection: PROTECTION, tables: [], storageRecorded: false })], {
        [pluginIdOf('demo')]: { readers: 1, bleEndpoints: 0 },
      });

      expect(await serviceWith(store).summaryOf(manifestOf('demo'))).toMatchObject({
        hasData: true,
        protected: false,
        protectionReason: null,
      });
    });

    it('marks the storage of a refused plugin without a record as unknown', async () => {
      install('legacy', 'legacy', { attraccessVersion: { min: '1.0.0' }, permissions: ['PLUGIN_STORAGE'] });
      const { store } = fakeStore([]);

      const summary = await serviceWith(store).summaryOf(manifestOf('legacy'));

      expect(summary.storageUnknown).toBe(true);
      expect(() => serviceWith(store).assertDeletable(summary, 'legacy')).toThrow(BadRequestException);
    });

    it('gives a second copy of an installed plugin name no data: the data is the other copy’s', async () => {
      install('demo', 'demo-legacy', { attraccessVersion: { min: '1.0.0' }, permissions: ['PLUGIN_STORAGE'] });
      install('demo', 'demo');
      const { store } = fakeStore([record('demo')]);

      expect(await serviceWith(store).summaryOf(manifestOf('demo-legacy'))).toMatchObject({
        hasData: false,
        storageUnknown: false,
      });
    });
  });

  describe('assertDeletable', () => {
    it('needs the plugin name, typed exactly, for protected data only', async () => {
      install('matter');
      const { store } = fakeStore([record('matter', { protection: PROTECTION })]);
      const service = serviceWith(store);
      const summary = await service.summaryOf(manifestOf('matter'));

      expect(() => service.assertDeletable(summary, undefined)).toThrow(/protected/);
      expect(() => service.assertDeletable(summary, 'Matter')).toThrow(BadRequestException);
      expect(() => service.assertDeletable(summary, 'matter')).not.toThrow();
      expect(() => service.assertDeletable({ ...summary, protected: false }, undefined)).not.toThrow();
    });
  });

  describe('removed plugins', () => {
    it('lists the data of plugins that are not installed, and rows no record names by their id', async () => {
      install('kept');
      const { store } = fakeStore([record('kept'), record('gone'), record('empty', { tables: [] })], {
        [pluginIdOf('kept')]: { readers: 1, bleEndpoints: 0 },
        'npm-unknown': { readers: 0, bleEndpoints: 3 },
      });

      const removed = await serviceWith(store).listRemoved();

      expect(removed.map(({ pluginName, pluginId, installed }) => ({ pluginName, pluginId, installed }))).toEqual([
        { pluginName: 'gone', pluginId: pluginIdOf('gone'), installed: false },
        { pluginName: null, pluginId: 'npm-unknown', installed: false },
      ]);
      await expect(serviceWith(store).findRemoved(pluginIdOf('kept'))).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lists the data of a plugin removed before the restart, although discovery still lists it', async () => {
      install('just-removed');
      const { store } = fakeStore([record('just-removed')]);
      markPluginRemoved(pluginIdOf('just-removed'));
      try {
        const removed = await serviceWith(store).listRemoved();

        expect(removed.map(({ pluginName, installed }) => ({ pluginName, installed }))).toEqual([
          { pluginName: 'just-removed', installed: false },
        ]);
        await expect(serviceWith(store).findRemoved(pluginIdOf('just-removed'))).resolves.toMatchObject({
          pluginName: 'just-removed',
        });
      } finally {
        clearRemovedPlugins();
      }
    });

    it('deletes the recorded tables, the readers and BLE endpoints of every id, then the record', async () => {
      const { store, state } = fakeStore([record('gone', { legacyPluginIds: ['folder-id'] })]);
      const service = serviceWith(store);

      const deletion = await service.deleteData(await service.findRemoved(pluginIdOf('gone')));

      expect(deletion).toMatchObject({ pluginName: 'gone', tables: 1, complete: true });
      expect(state.dropped).toEqual(['plugin_gone_items']);
      for (const id of [pluginIdOf('gone'), 'folder-id']) {
        expect(readers.deleteAllForPlugin).toHaveBeenCalledWith(id);
        expect(ble.deleteAllForPlugin).toHaveBeenCalledWith(id);
      }
      expect(state.records).toEqual([]);
    });

    it('never drops a table that lies in the namespace of another plugin', async () => {
      install('demo-extra');
      const { store, state } = fakeStore([
        record('demo', { tables: ['plugin_demo_items', 'plugin_demo_extra_items'] }),
      ]);
      const service = serviceWith(store);

      await service.deleteData(await service.findRemoved(pluginIdOf('demo')));

      expect(state.dropped).toEqual(['plugin_demo_items']);
    });

    it('reports an incomplete delete, runs the other parts and keeps the record', async () => {
      const { store, state } = fakeStore([record('gone')]);
      readers.deleteAllForPlugin.mockRejectedValueOnce(new Error('db locked'));
      const service = serviceWith(store);

      const deletion = await service.deleteData(await service.findRemoved(pluginIdOf('gone')));

      expect(deletion.complete).toBe(false);
      expect(ble.deleteAllForPlugin).toHaveBeenCalled();
      expect(state.records.map((kept) => kept.pluginName)).toEqual(['gone']);
    });
  });
});
