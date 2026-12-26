import { deviceReading } from '@attraccess/plugins-backend-sdk';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DeviceViewService, VIEW_LEASE_MS } from './device-view.service';

describe('DeviceViewService', () => {
  const view = { provider: 'fake', deviceId: 'plug', focus: 'all' } as const;
  const power = { key: 'power', name: { en: 'Power', de: 'Leistung' }, type: 'number', unit: 'W' } as const;
  let provider: FakeDeviceProvider;
  let devices: DeviceWatchService;
  let views: DeviceViewService;

  beforeEach(() => {
    jest.useFakeTimers();
    const registry = new DeviceProviderRegistry();
    provider = new FakeDeviceProvider();
    for (const state of ['on', 'energy', 'alarm', 'mode']) provider.setReading(state, deviceReading(null));
    registry.register('fake', provider);
    devices = new DeviceWatchService(registry);
    views = new DeviceViewService(devices);
  });

  afterEach(() => {
    views.onModuleDestroy();
    devices.onModuleDestroy();
    jest.useRealTimers();
  });

  it('observes a device until nobody asks any more', async () => {
    provider.set('power', 5);
    await views.look([view]);
    expect(provider.focus.get('plug')).toBe('all');
    jest.advanceTimersByTime(VIEW_LEASE_MS - 1);
    await views.look([view]);
    expect(views.open).toBe(1);
    jest.advanceTimersByTime(VIEW_LEASE_MS - 1);
    expect(provider.observers.size).toBe(1);
    jest.advanceTimersByTime(1);
    expect(provider.observers.size).toBe(0);
    expect(views.open).toBe(0);
  });

  it('keeps a device observed without waiting, on the same lease as a page that looks at it', async () => {
    views.keep([view]);
    expect(provider.observers.size).toBe(1);
    await views.look([view]);
    views.keep([view]);
    expect(views.open).toBe(1);
    jest.advanceTimersByTime(VIEW_LEASE_MS);
    expect(provider.observers.size).toBe(0);
  });

  it('ends with the module', async () => {
    provider.set('power', 5);
    await views.look([view]);
    views.onModuleDestroy();
    expect(provider.observers.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('waits only a moment for values that are never reported', async () => {
    let over = false;
    const look = views.look([view]).then(() => (over = true));
    await jest.advanceTimersByTimeAsync(499);
    expect(over).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await look;
  });

  it('looks once at each of many devices that answer one after another', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ ...view, deviceId: `plug-${index}` }));
    for (const { deviceId } of many) provider.devices.set(deviceId, { ...plugDescription(deviceId), parts: [] });
    const snapshot = jest.spyOn(provider, 'snapshot').mockImplementation(() => undefined);
    const look = views.look(many);
    await Promise.resolve();
    snapshot.mockRestore();
    const model = jest.spyOn(devices, 'model');
    for (const { deviceId } of many) provider.snapshot(deviceId);
    await look;
    // Twice per device and wait at most, not every device for every answer.
    expect(model.mock.calls.length).toBeLessThanOrEqual(4 * many.length);
  });

  it('waits for what a device says at first, and not for one that stays silent', async () => {
    const snapshot = jest.spyOn(provider, 'snapshot').mockImplementation(() => undefined);
    let over = false;
    const look = async () => {
      over = false;
      await views.look([view]);
      over = true;
    };
    const first = look();
    await Promise.resolve();
    expect(over).toBe(false);
    snapshot.mockRestore();
    // It answered, and one of its values comes a little later.
    provider.snapshot();
    await jest.advanceTimersByTimeAsync(400);
    expect(over).toBe(false);
    provider.set('power', 5);
    await first;
    expect(views.reading(view, 'main', power)).toMatchObject({ available: true, value: 5 });

    views.onModuleDestroy();
    jest.spyOn(provider, 'snapshot').mockImplementation(() => undefined);
    provider.values.delete('main/power');
    const silent = look();
    await jest.advanceTimersByTimeAsync(1_500);
    await silent;
    expect(views.reading(view, 'main', power)).toMatchObject({ available: false, reason: 'not_reported', unit: 'W' });
    // The next request does not wait again.
    await views.look([view]);
  });
});
