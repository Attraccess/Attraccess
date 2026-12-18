import { DeviceProviderRegistry } from './provider-registry.service';
import { FakeDeviceProvider } from './testing/fake-device-provider.test-fixture';

describe('DeviceProviderRegistry', () => {
  it('removes what a plugin registered, and nothing of anybody else', () => {
    const registry = new DeviceProviderRegistry();
    const changes: string[] = [];
    registry.register('http', new FakeDeviceProvider());
    registry.register('shelly', new FakeDeviceProvider(), '@attraccess/plugin-shelly');
    registry.onChange(({ kind, key }) => changes.push(`${kind} ${key}`));
    for (const owner of ['http', 'shelly']) registry.removeOf(owner);
    expect(registry.all().map(({ key }) => key)).toEqual(['http', 'shelly']);
    registry.removeOf('@attraccess/plugin-shelly');
    expect(registry.all().map(({ key }) => key)).toEqual(['http']);
    expect(changes).toEqual(['unregistered shelly']);
  });
});
