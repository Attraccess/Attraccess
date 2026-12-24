import { describe, expect, it } from '@jest/globals';
import { DeviceProviderRegistry } from '../../devices/provider-registry.service';
import { FakeDeviceProvider } from '../../devices/testing/fake-device-provider.test-fixture';
import { createPluginDevicesContext, deviceProviderKeyOf, removePluginDevices } from './plugin-devices-context';

describe('deviceProviderKeyOf', () => {
  it.each([
    ['shelly', 'shelly'],
    ['@attraccess/plugin-shelly', 'shelly'],
    ['@someone/plugin-shelly', '@someone/plugin-shelly'],
  ])('names the provider of %s as %s', (pluginName, key) => {
    expect(deviceProviderKeyOf(pluginName)).toBe(key);
  });
});

describe('the devices of a plugin', () => {
  const registry = new DeviceProviderRegistry();
  const refs = { get: () => registry } as never;
  const register = (pluginName: string) =>
    createPluginDevicesContext(pluginName, refs).register(new FakeDeviceProvider());

  // Nothing is registered under these keys yet: it must not depend on who comes first.
  it.each(['http', 'mqtt', 'companion', 'custom', '@attraccess/plugin-mqtt', '@attraccess/plugin-custom'])(
    'are refused for a plugin called %s',
    (pluginName) => {
      expect(() => register(pluginName)).toThrow(`The plugin "${pluginName}" cannot offer devices`);
      expect(registry.all()).toEqual([]);
    },
  );

  it('are registered with the version of the plugin, which its pictures are kept for', () => {
    createPluginDevicesContext('acme', refs, '2.0.0').register(new FakeDeviceProvider());
    expect(registry.get('acme')?.version).toBe('2.0.0');
    removePluginDevices(refs, 'acme');
  });

  it('go away with the plugin that offers them only', () => {
    registry.register('http', new FakeDeviceProvider());
    register('@attraccess/plugin-shelly');
    for (const stopped of ['http', 'shelly']) removePluginDevices(refs, stopped);
    expect(registry.all().map(({ key }) => key)).toEqual(['http', 'shelly']);
    removePluginDevices(refs, '@attraccess/plugin-shelly');
    expect(registry.all().map(({ key }) => key)).toEqual(['http']);
  });
});
