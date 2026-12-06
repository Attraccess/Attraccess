import { PluginService } from '../plugin.service';
import { pluginIdOf } from '../runtime/plugin-identity';
import type { InstalledNpmPlugin } from './package-models';
import { NpmPluginState } from './plugin-state';

describe('NpmPluginState.findInstalledByPluginId', () => {
  const installed = (name: string, installPath: string) => ({ name, installPath }) as InstalledNpmPlugin;
  const npmDemo = installed('demo', 'npm-ZGVtbw');
  const state = () => {
    const npmState = new NpmPluginState();
    jest.spyOn(npmState, 'listInstalled').mockReturnValue([npmDemo]);
    return npmState;
  };
  const discover = (...manifests: Array<{ id: string; name: string; pluginDirectory: string }>) =>
    jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue(manifests as never);

  afterEach(() => jest.restoreAllMocks());

  it('finds the package in the folder of the discovered plugin with the id', () => {
    discover({ id: pluginIdOf('demo'), name: 'demo', pluginDirectory: 'npm-ZGVtbw' });

    expect(state().findInstalledByPluginId(pluginIdOf('demo'))).toBe(npmDemo);
  });

  it('never takes an uploaded copy of the same plugin name for the package', () => {
    discover({ id: pluginIdOf('demo'), name: 'demo', pluginDirectory: 'demo' });

    expect(state().findInstalledByPluginId(pluginIdOf('demo'))).toBeUndefined();
  });

  it('finds the package by its name when discovery cannot read its manifest', () => {
    discover();

    expect(state().findInstalledByPluginId(pluginIdOf('demo'))).toBe(npmDemo);
    expect(state().findInstalledByPluginId(pluginIdOf('other'))).toBeUndefined();
  });
});
