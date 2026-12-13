import { DeviceProviderRegistry } from './provider-registry.service';
import { FakeDeviceProvider } from './testing/fake-device-provider.test-fixture';

describe('DeviceProviderRegistry', () => {
  it('removes what a plugin registered, and nothing of anybody else', () => {
    const registry = new DeviceProviderRegistry();
    const changes: string[] = [];
    registry.register('custom', new FakeDeviceProvider());
    registry.register('shelly', new FakeDeviceProvider(), '@attraccess/plugin-shelly');
    registry.onChange(({ kind, key }) => changes.push(`${kind} ${key}`));
    for (const owner of ['custom', 'shelly']) registry.removeOf(owner);
    expect(registry.all().map(({ key }) => key)).toEqual(['custom', 'shelly']);
    registry.removeOf('@attraccess/plugin-shelly');
    expect(registry.all().map(({ key }) => key)).toEqual(['custom']);
    expect(changes).toEqual(['unregistered shelly']);
  });
});
