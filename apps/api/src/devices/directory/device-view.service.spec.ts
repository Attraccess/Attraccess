import { DeviceWatchService } from '../device-watch.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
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

  it('ends with the module', async () => {
    await views.look([view]);
    views.onModuleDestroy();
    expect(provider.observers.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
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
    provider.set('power', 5);
    provider.snapshot();
    await first;
    expect(views.reading(view, 'main', power)).toMatchObject({ available: true, value: 5 });

    views.onModuleDestroy();
    jest.spyOn(provider, 'snapshot').mockImplementation(() => undefined);
    const silent = look();
    await jest.advanceTimersByTimeAsync(1_500);
    await silent;
    expect(views.reading(view, 'main', power)).toMatchObject({ available: false, reason: 'not_reported', unit: 'W' });
    // The next request does not wait again.
    await views.look([view]);
  });
});
