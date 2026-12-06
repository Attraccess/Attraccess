import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { writeFileSync } from 'fs';
import { join } from 'path';
import type { PluginDataRecord, PluginDataStore } from './persistence/plugin-data-store.port';
import { migratePluginIdentities, pluginLegacyIds } from './plugin-identity-migration';
import { PluginService } from './plugin.service';
import { folderPluginId, legacyPluginIdsOf, pluginIdOf, recordedLegacyIdsOf } from './runtime/plugin-identity';

function fakeStore(records: Partial<PluginDataRecord>[] = []) {
  const store: jest.Mocked<PluginDataStore> = {
    listRecords: jest.fn(async () => records as PluginDataRecord[]),
    findRecord: jest.fn(),
    recordLegacyIds: jest.fn(async () => undefined),
    moveIdentity: jest.fn(async () => ({ readers: 0, bleEndpoints: 0 })),
    countRowsByPluginId: jest.fn(),
    dropRecordedStorage: jest.fn(),
    deleteRecord: jest.fn(),
  };
  return store;
}

describe('migratePluginIdentities', () => {
  const fixture = registerPluginServiceFixture();

  const install = (name: string, folder: string, manifest: Record<string, unknown> = {}) => {
    fixture.writePlugin(fixture.root, folder, { ...fixture.VALID_MANIFEST, name, ...manifest });
    PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
  };

  it('records the folder id of a plugin whose folder gave it another id and moves its rows to the new id', async () => {
    install('demo', 'hand-placed');
    const store = fakeStore();
    store.moveIdentity.mockResolvedValue({ readers: 2, bleEndpoints: 1 });

    await migratePluginIdentities(store);

    expect(store.recordLegacyIds).toHaveBeenCalledWith('demo', [folderPluginId('hand-placed')]);
    expect(store.moveIdentity).toHaveBeenCalledWith(
      legacyPluginIdsOf({ name: 'demo', pluginDirectory: 'hand-placed', recordedIds: [folderPluginId('hand-placed')] }),
      pluginIdOf('demo'),
    );
    expect(recordedLegacyIdsOf('demo')).toEqual([folderPluginId('hand-placed')]);
  });

  it('records nothing again for a ZIP upload, whose folder is its name, or an id already recorded', async () => {
    install('zip', 'zip');
    install('known', 'known-folder');
    const store = fakeStore([{ pluginName: 'known', legacyPluginIds: [folderPluginId('known-folder')] }]);

    await migratePluginIdentities(store);

    expect(store.recordLegacyIds).not.toHaveBeenCalled();
    expect(store.moveIdentity).toHaveBeenCalledTimes(2);
  });

  it('leaves a second copy of an installed name alone', async () => {
    install('demo', 'demo-legacy', { attraccessVersion: { min: '1.0.0' } });
    install('demo', 'demo');
    const store = fakeStore();

    await migratePluginIdentities(store);

    expect(store.moveIdentity).toHaveBeenCalledTimes(1);
    expect(store.recordLegacyIds).not.toHaveBeenCalled();
  });

  it('migrates nothing when the records cannot be read, and never throws', async () => {
    install('demo', 'hand-placed');
    const store = fakeStore();
    store.listRecords.mockRejectedValue(new Error('no table'));

    await expect(migratePluginIdentities(store)).resolves.toBeUndefined();

    expect(store.moveIdentity).not.toHaveBeenCalled();
  });

  it('goes on with the other plugins when moving one fails', async () => {
    install('first', 'first-folder');
    install('second', 'second-folder');
    const store = fakeStore();
    store.moveIdentity.mockRejectedValueOnce(new Error('locked'));

    await expect(migratePluginIdentities(store)).resolves.toBeUndefined();

    expect(store.moveIdentity).toHaveBeenCalledTimes(2);
  });

  it('names the npm package of the plugin folder among its legacy ids', () => {
    install('demo', 'demo-folder');
    writeFileSync(join(fixture.root, 'demo-folder', 'package.json'), JSON.stringify({ name: '@acme/demo' }));

    expect(pluginLegacyIds({ name: 'demo', pluginDirectory: 'demo-folder' })).toEqual(
      legacyPluginIdsOf({ name: 'demo', pluginDirectory: 'demo-folder', packageNames: ['@acme/demo'] }),
    );
  });
});
