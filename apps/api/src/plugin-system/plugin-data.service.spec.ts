import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { PluginDataRecord, PluginDataStore, PluginOwnedRowCounts } from './persistence/plugin-data-store.port';
import { PLUGIN_DATA_TARGET, PluginDataService } from './plugin-data.service';
import { PluginMigrationService } from './plugin-migration.service';
import { PluginService } from './plugin.service';
import { legacyPluginIdsOf, npmPluginDirectory, pluginIdOf } from './runtime/plugin-identity';
import {
  clearRemovedPlugins,
  markPluginInstalled,
  markPluginRemoved,
  markPluginUninstalled,
} from './runtime/removed-plugins';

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
  /** The bundle-free check for committed storage the host has no record of (none, unless a test says so). */
  let committedStorage: jest.SpyInstance;

  beforeEach(() => {
    readers.deleteAllForPlugin.mockClear().mockResolvedValue(undefined);
    ble.deleteAllForPlugin.mockClear().mockResolvedValue(undefined);
    committedStorage = jest.spyOn(PluginMigrationService, 'hasCommittedStorage').mockResolvedValue(false);
  });

  afterEach(() => clearRemovedPlugins());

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
        [PLUGIN_DATA_TARGET]: {
          ids: expect.arrayContaining([pluginIdOf('demo'), legacyId]),
          record: expect.objectContaining({ pluginName: 'demo' }),
        },
      });
    });

    it('reads the records and row counts once for every plugin of a removal', async () => {
      install('first');
      install('second');
      const { store } = fakeStore([record('first'), record('second')]);

      const summaries = await serviceWith(store).summariesOf([manifestOf('first'), manifestOf('second')]);

      expect(summaries.map(({ pluginName }) => pluginName)).toEqual(['first', 'second']);
      expect(store.listRecords).toHaveBeenCalledTimes(1);
      expect(store.countRowsByPluginId).toHaveBeenCalledTimes(1);
      expect(store.findRecord).not.toHaveBeenCalled();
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
      committedStorage.mockResolvedValue(true);

      const summary = await serviceWith(store).summaryOf(manifestOf('legacy'));

      expect(summary.storageUnknown).toBe(true);
      expect(committedStorage).toHaveBeenCalledWith('legacy');
      expect(() => serviceWith(store).assertDeletable(summary, 'legacy')).toThrow(BadRequestException);
    });

    it('marks the storage of a 1.x plugin (DATABASE_ACCESS) with committed tables and no record as unknown', async () => {
      install('wago', 'wago', { attraccessVersion: { min: '1.0.0' }, permissions: ['DATABASE_ACCESS'] });
      const { store } = fakeStore([]);
      committedStorage.mockResolvedValue(true);

      expect(await serviceWith(store).summaryOf(manifestOf('wago'))).toMatchObject({ storageUnknown: true });
    });

    it('marks the storage of a loadable plugin that never got a record (it failed at the first boot) as unknown', async () => {
      install('quarantined', 'quarantined', { permissions: ['PLUGIN_STORAGE'] });
      const { store } = fakeStore([record('quarantined', { namespace: null, tables: [], storageRecorded: false })]);
      committedStorage.mockResolvedValue(true);

      const summary = await serviceWith(store).summaryOf(manifestOf('quarantined'));

      expect(PluginService.isPluginRefused(manifestOf('quarantined'))).toBe(false);
      expect(summary.storageUnknown).toBe(true);
    });

    it('knows the storage of a plugin without committed storage, and of one with a record, without guessing', async () => {
      install('plain');
      install('recorded');
      const { store } = fakeStore([record('recorded')]);

      const [plain, recorded] = await serviceWith(store).summariesOf([manifestOf('plain'), manifestOf('recorded')]);

      expect(plain.storageUnknown).toBe(false);
      expect(recorded.storageUnknown).toBe(false);
      expect(committedStorage).toHaveBeenCalledTimes(1);
      expect(committedStorage).toHaveBeenCalledWith('plain');
    });

    it('gives a manifest without a name no data instead of failing', async () => {
      install('named');
      fixture.writePlugin(fixture.root, 'nameless', { ...fixture.VALID_MANIFEST, name: undefined });
      PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
      const { store } = fakeStore([record('gone')], { [pluginIdOf('gone')]: { readers: 1, bleEndpoints: 0 } });
      const service = serviceWith(store);

      expect(await service.summaryOf(manifestOf('nameless'))).toMatchObject({ pluginName: null, hasData: false });
      expect((await service.listRemoved()).map(({ pluginName }) => pluginName)).toEqual(['gone']);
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

    it('keeps the data of an installed npm plugin whose manifest is damaged', async () => {
      const folder = npmPluginDirectory('@acme/demo');
      mkdirSync(join(fixture.root, folder));
      writeFileSync(join(fixture.root, folder, 'plugin.json'), 'not JSON');
      writeFileSync(
        join(fixture.root, '.npm-plugin-state.json'),
        JSON.stringify([{ name: '@acme/demo', version: '1.0.0', installPath: folder }]),
      );
      PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
      const { store } = fakeStore([record('@acme/demo', { namespace: 'acme_demo' }), record('gone')], {
        [pluginIdOf('@acme/demo')]: { readers: 1, bleEndpoints: 0 },
      });

      expect((await serviceWith(store).listRemoved()).map(({ pluginName }) => pluginName)).toEqual(['gone']);

      // Once the damaged plugin is removed, its data is a removed plugin's.
      markPluginRemoved((manifestOf(folder) as { id: string }).id);
      expect((await serviceWith(store).listRemoved()).map(({ pluginName }) => pluginName)).toEqual([
        '@acme/demo',
        'gone',
      ]);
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

    it('never throws: a failing store is reported as an incomplete delete, and the rows still go', async () => {
      const { store, state } = fakeStore([record('gone')]);
      const service = serviceWith(store);
      const summary = await service.findRemoved(pluginIdOf('gone'));
      store.findRecord.mockRejectedValue(new Error('connection lost'));
      store.listRecords.mockRejectedValue(new Error('connection lost'));

      const deletion = await service.deleteData(summary);

      expect(deletion).toMatchObject({ pluginName: 'gone', tables: 0, complete: false });
      expect(readers.deleteAllForPlugin).toHaveBeenCalledWith(pluginIdOf('gone'));
      expect(state.dropped).toEqual([]);
      expect(store.deleteRecord).not.toHaveBeenCalled();
    });

    it('deletes the rows under exactly the ids it listed, without reading the record again', async () => {
      const { store } = fakeStore([record('gone', { legacyPluginIds: ['folder-id'] })]);
      const service = serviceWith(store);
      const summary = await service.findRemoved(pluginIdOf('gone'));
      store.findRecord.mockClear();

      await service.deleteData(summary);

      const listed = summary[PLUGIN_DATA_TARGET].ids;
      expect(readers.deleteAllForPlugin.mock.calls.map(([id]) => id)).toEqual([...listed]);
      expect(ble.deleteAllForPlugin.mock.calls.map(([id]) => id)).toEqual([...listed]);
      expect(store.findRecord).not.toHaveBeenCalled();
    });

    it('lists the data of a removed plugin with committed storage but no record of its tables as unknown', async () => {
      const { store } = fakeStore([record('legacy', { namespace: null, tables: [], storageRecorded: false })], {
        [pluginIdOf('legacy')]: { readers: 1, bleEndpoints: 0 },
      });
      committedStorage.mockResolvedValue(true);
      const service = serviceWith(store);

      const summary = await service.findRemoved(pluginIdOf('legacy'));

      expect(summary.storageUnknown).toBe(true);
      expect(() => service.assertDeletable(summary, 'legacy')).toThrow(BadRequestException);
    });

    describe('a storage namespace an installed plugin shares', () => {
      // `Demo` and `demo` both have the namespace `demo`: the same tables and the same bookkeeping.
      const sameNamespace = () =>
        record('Demo', { namespace: 'demo', tables: ['plugin_demo_items'], legacyPluginIds: [] });

      it('does not list the record: its storage is the installed plugin’s too', async () => {
        install('demo');
        const { store } = fakeStore([sameNamespace()], { [pluginIdOf('Demo')]: { readers: 1, bleEndpoints: 0 } });

        expect(await serviceWith(store).listRemoved()).toEqual([]);
      });

      it('refuses the drop when the installed plugin arrived after the listing, and keeps the record', async () => {
        const { store, state } = fakeStore([sameNamespace()]);
        const service = serviceWith(store);
        const summary = await service.findRemoved(pluginIdOf('Demo'));
        markPluginInstalled('demo');

        const deletion = await service.deleteData(summary);

        expect(deletion).toMatchObject({ tables: 0, complete: false });
        expect(store.dropRecordedStorage).not.toHaveBeenCalled();
        expect(state.records.map(({ pluginName }) => pluginName)).toEqual(['Demo']);
      });

      it('still deletes the data of two removed plugins that share it', async () => {
        const { store, state } = fakeStore([
          sameNamespace(),
          record('demo', { namespace: 'demo', tables: ['plugin_demo_notes'] }),
        ]);
        const service = serviceWith(store);

        const deletion = await service.deleteData(await service.findRemoved(pluginIdOf('Demo')));

        expect(deletion.complete).toBe(true);
        expect(state.dropped).toEqual(['plugin_demo_items']);
      });
    });

    describe('a plugin installed again before the restart', () => {
      it('is no longer listed, whichever way it was installed, until it is removed again', async () => {
        install('demo');
        const { store } = fakeStore([record('demo')]);
        const service = serviceWith(store);
        markPluginRemoved(pluginIdOf('demo'));
        expect((await service.listRemoved()).map(({ pluginName }) => pluginName)).toEqual(['demo']);

        markPluginInstalled('demo');
        expect(await service.listRemoved()).toEqual([]);
        await expect(service.findRemoved(pluginIdOf('demo'))).rejects.toBeInstanceOf(NotFoundException);

        markPluginUninstalled('demo');
        expect((await service.listRemoved()).map(({ pluginName }) => pluginName)).toEqual(['demo']);
      });

      it('claims its rows although discovery finds it only after the restart', async () => {
        const { store } = fakeStore([record('gone')], { [pluginIdOf('gone')]: { readers: 2, bleEndpoints: 0 } });
        markPluginInstalled('gone');

        expect(await serviceWith(store).listRemoved()).toEqual([]);
      });
    });
  });
});
