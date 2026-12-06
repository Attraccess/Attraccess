import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { PluginPermission } from '@attraccess/plugins-backend-sdk';
import type { ModuleRef } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash } from 'crypto';
import { rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { EncryptionService } from '../encryption/encryption.service';
import type { PluginDataRecord, PluginDataStore } from './persistence/plugin-data-store.port';
import {
  loadRecordedLegacyIds,
  migratePluginIdentities,
  pluginLegacyIds,
  runningPluginLegacyIds,
} from './plugin-identity-migration';
import type { LoadedPluginManifest } from './plugin.manifest';
import { PluginModule } from './plugin.module';
import { PluginService } from './plugin.service';
import { recordedLegacyIdsOf, setRecordedLegacyIds } from './runtime/plugin-identity';

/** The id before ATT-1529 (and the id of a plugin name now): the hash of the folder name. */
const oldId = (folder: string) => createHash('sha256').update(folder).digest('base64url').slice(0, 21);
const npmFolder = (packageName: string) => `npm-${Buffer.from(packageName).toString('base64url')}`;

function fakeStore(records: Partial<PluginDataRecord>[] = []) {
  const store: jest.Mocked<PluginDataStore> = {
    listRecords: jest.fn(async () => records as PluginDataRecord[]),
    findRecord: jest.fn(),
    // Kept like the real store: a later boot reads what an earlier one recorded.
    recordLegacyIds: jest.fn(async (pluginName: string, ids: readonly string[]) => {
      const index = records.findIndex((candidate) => candidate.pluginName === pluginName);
      const known = index < 0 ? [] : (records[index].legacyPluginIds ?? []);
      const recorded = { ...records[index], pluginName, legacyPluginIds: [...known, ...ids] };
      if (index < 0) records.push(recorded);
      else records[index] = recorded;
    }),
    moveIdentity: jest.fn(async () => ({ readers: 0, bleEndpoints: 0 })),
    countRowsByPluginId: jest.fn(),
    dropRecordedStorage: jest.fn(),
    deleteRecord: jest.fn(),
  };
  return store;
}

describe('migratePluginIdentities', () => {
  const fixture = registerPluginServiceFixture();

  beforeEach(() => setRecordedLegacyIds([]));

  const install = (name: string, folder: string, manifest: Record<string, unknown> = {}) => {
    fixture.writePlugin(fixture.root, folder, { ...fixture.VALID_MANIFEST, name, ...manifest });
    PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
  };
  const installFromNpm = (packageName: string, name: string, manifest: Record<string, unknown> = {}) => {
    const folder = npmFolder(packageName);
    install(name, folder, manifest);
    writeFileSync(join(fixture.root, folder, 'package.json'), JSON.stringify({ name: packageName }));
    writeFileSync(
      join(fixture.root, '.npm-plugin-state.json'),
      JSON.stringify([{ name: packageName, installPath: folder, version: '1.0.0' }]),
    );
    PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
  };
  const movedFrom = (store: jest.Mocked<PluginDataStore>, name: string) =>
    store.moveIdentity.mock.calls.find(([, to]) => to === oldId(name))?.[0];

  it('records the folder id of a plugin whose folder gave it another id and moves its rows to the new id', async () => {
    install('demo', 'hand-placed');
    const store = fakeStore();
    store.moveIdentity.mockResolvedValue({ readers: 2, bleEndpoints: 1 });

    await migratePluginIdentities(store);

    expect(store.recordLegacyIds).toHaveBeenCalledWith('demo', [oldId('hand-placed')]);
    expect(store.moveIdentity).toHaveBeenCalledWith([oldId('hand-placed'), oldId(npmFolder('demo'))], oldId('demo'));
    expect(recordedLegacyIdsOf('demo')).toEqual([oldId('hand-placed')]);
  });

  it('records nothing again for a ZIP upload, whose folder is its name, or an id already recorded', async () => {
    install('zip', 'zip');
    install('known', 'known-folder');
    const store = fakeStore([{ pluginName: 'known', legacyPluginIds: [oldId('known-folder')] }]);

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

    expect(pluginLegacyIds({ name: 'demo', pluginDirectory: 'demo-folder' })).toEqual([
      oldId('demo-folder'),
      oldId(npmFolder('demo')),
      oldId(npmFolder('@acme/demo')),
    ]);
  });

  it("never gives a fork whose package.json names another plugin's npm package that plugin's readers", async () => {
    installFromNpm('@attraccess/plugin-matter', 'matter');
    install('matter-fork', 'matter-fork');
    writeFileSync(
      join(fixture.root, 'matter-fork', 'package.json'),
      JSON.stringify({ name: '@attraccess/plugin-matter' }),
    );
    const store = fakeStore();

    await migratePluginIdentities(store);

    const matterFolderId = oldId(npmFolder('@attraccess/plugin-matter'));
    expect(movedFrom(store, 'matter')).toContain(matterFolderId);
    expect(movedFrom(store, 'matter-fork')).toEqual([oldId(npmFolder('matter-fork'))]);
    expect(store.recordLegacyIds).toHaveBeenCalledTimes(1);
    expect(store.recordLegacyIds).toHaveBeenCalledWith('matter', [matterFolderId]);
    expect(pluginLegacyIds({ name: 'matter-fork', pluginDirectory: 'matter-fork' })).not.toContain(matterFolderId);
  });

  it("never gives a plugin in a hand-placed folder named after another plugin that plugin's readers", async () => {
    installFromNpm('@acme/shelly', 'shelly');
    install('foo', 'shelly');
    const store = fakeStore();

    await migratePluginIdentities(store);

    expect(movedFrom(store, 'foo')).toEqual([oldId(npmFolder('foo'))]);
    expect(movedFrom(store, 'foo')).not.toContain(oldId('shelly'));
    expect(store.recordLegacyIds).not.toHaveBeenCalledWith('foo', expect.anything());
    expect(pluginLegacyIds({ name: 'foo', pluginDirectory: 'shelly' })).toEqual([oldId(npmFolder('foo'))]);
  });

  it('never claims ids another plugin recorded, installed or not', async () => {
    install('foo', 'old-folder');
    const store = fakeStore([{ pluginName: 'removed', legacyPluginIds: [oldId('old-folder')] }]);

    await migratePluginIdentities(store);

    expect(movedFrom(store, 'foo')).toEqual([oldId(npmFolder('foo'))]);
    expect(store.recordLegacyIds).not.toHaveBeenCalled();
  });

  it('keeps decrypting values of an npm install after the plugin is installed from a ZIP instead', async () => {
    const encryption = new EncryptionService({
      get: (key: string) => (key === 'app' ? { AUTH_SESSION_SECRET: 'identity-switch-secret' } : undefined),
    } as never);
    const npmKeyId = oldId(npmFolder('@acme/demo'));
    const store = fakeStore();
    // First boot on the npm install: its folder id is recorded.
    installFromNpm('@acme/demo', 'demo', { permissions: [PluginPermission.MANAGE_SECRETS] });
    await migratePluginIdentities(store);
    // The npm install is replaced by a ZIP upload of the same plugin (whose folder is its name); the next boot.
    rmSync(join(fixture.root, npmFolder('@acme/demo')), { recursive: true, force: true });
    rmSync(join(fixture.root, '.npm-plugin-state.json'));
    install('demo', 'demo', { permissions: [PluginPermission.MANAGE_SECRETS] });
    await migratePluginIdentities(store);

    const manifest = PluginService.getDiscoveredPlugins().find(
      (plugin) => plugin.name === 'demo',
    ) as LoadedPluginManifest;
    expect(manifest.pluginDirectory).toBe('demo');
    expect(pluginLegacyIds(manifest)).toContain(npmKeyId);

    const moduleRef = { get: jest.fn(() => encryption) } as unknown as ModuleRef;
    new PluginModule({}, new EventEmitter2(), moduleRef);
    const context = (
      PluginModule as unknown as {
        createPluginContext(m: LoadedPluginManifest): import('@attraccess/plugins-backend-sdk').PluginContext;
      }
    ).createPluginContext(manifest);

    expect(context.secrets.decrypt(encryption.encryptForPlugin(npmKeyId, 'npm-era secret'))).toBe('npm-era secret');
    // New values use the key of the name's id, which needs no fallback.
    expect(encryption.decryptForPlugin(oldId('demo'), context.secrets.encrypt('new secret'))).toBe('new secret');
  });
});

describe('runningPluginLegacyIds', () => {
  const fixture = registerPluginServiceFixture();

  it('works the ids out once and again only after the recorded ids change', () => {
    fixture.writePlugin(fixture.root, 'demo-folder', { ...fixture.VALID_MANIFEST, name: 'demo' });
    PluginService.configure({ PLUGIN_DIR: fixture.root, RESTART_BY_EXIT: true });
    setRecordedLegacyIds([]);
    const manifest = PluginService.getDiscoveredPlugins()[0];
    const before = [oldId('demo-folder'), oldId(npmFolder('demo'))];

    expect(runningPluginLegacyIds(manifest)).toEqual(before);
    writeFileSync(join(fixture.root, 'demo-folder', 'package.json'), JSON.stringify({ name: '@acme/demo' }));
    expect(runningPluginLegacyIds(manifest)).toEqual(before);

    setRecordedLegacyIds([['demo', ['recorded-id']]]);
    expect(runningPluginLegacyIds(manifest)).toEqual([...before, oldId(npmFolder('@acme/demo')), 'recorded-id']);
  });
});

describe('loadRecordedLegacyIds', () => {
  beforeEach(() => setRecordedLegacyIds([]));

  it('loads the recorded legacy ids without migrating anything', async () => {
    const store = fakeStore([{ pluginName: 'demo', legacyPluginIds: ['recorded-id'] }]);

    await loadRecordedLegacyIds(store);

    expect(recordedLegacyIdsOf('demo')).toEqual(['recorded-id']);
    expect(store.recordLegacyIds).not.toHaveBeenCalled();
    expect(store.moveIdentity).not.toHaveBeenCalled();
  });

  it('logs a failure to read the records and never throws', async () => {
    const store = fakeStore();
    store.listRecords.mockRejectedValue(new Error('no table'));

    await expect(loadRecordedLegacyIds(store)).resolves.toBeUndefined();

    expect(recordedLegacyIdsOf('demo')).toEqual([]);
  });
});
