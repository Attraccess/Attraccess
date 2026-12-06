import { createHash } from 'crypto';
import { duplicatePluginId, folderPluginId, legacyPluginIdsOf, pluginIdOf } from './plugin-identity';

/** The id before ATT-1529: the hash of the plugin's folder name. */
const oldId = (folder: string) => createHash('sha256').update(folder).digest('base64url').slice(0, 21);
const npmFolder = (packageName: string) => `npm-${Buffer.from(packageName).toString('base64url')}`;

describe('plugin identity', () => {
  it('derives the id from the plugin name alone, as 21 base64url characters', () => {
    expect(pluginIdOf('matter')).toBe(oldId('matter'));
    expect(pluginIdOf('matter')).toMatch(/^[A-Za-z0-9_-]{21}$/);
    // A ZIP upload used the plugin name as its folder: its id does not change.
    expect(pluginIdOf('matter')).toBe(folderPluginId('matter'));
  });

  it('keeps a duplicate copy apart from every name or folder id', () => {
    expect(duplicatePluginId('matter')).not.toBe(pluginIdOf('matter'));
    expect(duplicatePluginId('matter')).not.toBe(folderPluginId('matter'));
  });

  it('lists the folder, npm and recorded ids the plugin may have had, never its current id', () => {
    const legacy = legacyPluginIdsOf({
      name: 'matter',
      pluginDirectory: npmFolder('@attraccess/plugin-matter'),
      packageNames: ['@attraccess/plugin-matter', '@attraccess/plugin-matter'],
      recordedIds: ['hand-placed-id', pluginIdOf('matter'), 'not an id!'],
    });

    expect(legacy).toEqual([
      oldId(npmFolder('@attraccess/plugin-matter')),
      oldId(npmFolder('matter')),
      'hand-placed-id',
    ]);
  });

  it('lists only the npm id of its name for a plugin known by name alone', () => {
    expect(legacyPluginIdsOf({ name: 'demo' })).toEqual([oldId(npmFolder('demo'))]);
  });

  it("never lists another plugin's current id, folder id or recorded ids", () => {
    const legacy = legacyPluginIdsOf(
      {
        name: 'fork',
        pluginDirectory: 'shelly',
        packageNames: ['@attraccess/plugin-matter', '@acme/fork'],
        recordedIds: ['recorded-by-other', 'own-recorded'],
      },
      [
        // Its hand-placed folder carries the name of an installed plugin.
        { name: 'shelly', pluginDirectory: npmFolder('@acme/shelly') },
        // Its package.json names the npm package of another installed plugin.
        { name: 'matter', pluginDirectory: npmFolder('@attraccess/plugin-matter') },
        { name: 'removed', recordedIds: ['recorded-by-other'] },
        // Its own name claims nothing against itself; a manifest without a string name claims no name id.
        { name: 'fork', pluginDirectory: 'fork', recordedIds: ['own-recorded'] },
        { name: 42, recordedIds: [] },
      ],
    );

    expect(legacy).toEqual([oldId(npmFolder('fork')), oldId(npmFolder('@acme/fork')), 'own-recorded']);
  });

  it('names no legacy id for a manifest whose name is not a string', () => {
    expect(legacyPluginIdsOf({ name: 7 as unknown as string, pluginDirectory: 'folder' })).toEqual([]);
  });
});
