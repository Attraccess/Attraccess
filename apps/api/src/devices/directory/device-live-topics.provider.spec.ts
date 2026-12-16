import { liveSubscriptionKey } from '@attraccess/shared';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { eventually } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
import { DeviceLiveTopicsProvider } from './device-live-topics.provider';

const subscription = { topic: 'device', provider: 'fake', deviceId: 'plug' } as const;

describe('the device live topic', () => {
  let provider: FakeDeviceProvider;
  let watch: DeviceWatchService;
  let topic: DeviceLiveTopicsProvider;

  beforeEach(() => {
    const registry = new DeviceProviderRegistry();
    watch = new DeviceWatchService(registry);
    provider = new FakeDeviceProvider();
    registry.register('fake', provider).setReady(true);
    topic = new DeviceLiveTopicsProvider({ register: jest.fn() } as never, watch);
  });

  afterEach(() => watch.onModuleDestroy());

  it('needs resources.update', () => {
    const user = (permissions: string[]) => ({ effectivePermissions: new Set(permissions) }) as never;
    expect(topic.authorize([subscription], user(['resources.update'])).size).toBe(0);
    expect([...topic.authorize([subscription], user(['resources.read'])).keys()]).toEqual([
      liveSubscriptionKey(subscription),
    ]);
  });

  it('tells a changed value quickly, and events as they happen', async () => {
    const seen: Record<string, unknown>[] = [];
    const listening = topic.source(subscription).subscribe(({ data }) => seen.push(data as Record<string, unknown>));
    await eventually(() => expect(seen.length).toBeGreaterThan(0));
    provider.set('power', 17);
    await eventually(() =>
      expect(
        seen.some(
          ({ readings }) =>
            (readings as { state: string; reading: { value: unknown } }[] | undefined)?.some(
              ({ state, reading }) => state === 'power' && reading.value === 17,
            ),
        ),
      ).toBe(true),
    );
    provider.event();
    await eventually(() => expect(seen.some(({ eventType }) => eventType === 'event')).toBe(true));
    listening.unsubscribe();
  });

  it('holds the observation while somebody listens and releases it afterwards', async () => {
    const listening = topic.source(subscription).subscribe();
    await eventually(() => expect(provider.observers.has('plug')).toBe(true));
    listening.unsubscribe();
    expect(provider.observers.has('plug')).toBe(false);
  });
});
