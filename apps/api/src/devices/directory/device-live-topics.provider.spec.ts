import { liveSubscriptionKey } from '@attraccess/shared';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { eventually } from '../testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../testing/fake-device-provider.test-fixture';
import { DEVICE_LIVE_BATCH_MS, DeviceLiveTopicsProvider } from './device-live-topics.provider';

const subscription = { topic: 'device', provider: 'fake', deviceId: 'plug' } as const;

describe('the device live topic', () => {
  let provider: FakeDeviceProvider;
  let watch: DeviceWatchService;
  let topic: DeviceLiveTopicsProvider;
  let unregister: () => void;

  beforeEach(() => {
    const registry = new DeviceProviderRegistry();
    watch = new DeviceWatchService(registry);
    provider = new FakeDeviceProvider();
    const registration = registry.register('fake', provider);
    registration.setReady(true);
    unregister = registration.unregister;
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
        seen.some(({ readings }) =>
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

  it('keeps the observation while a second page still listens after the first one left', async () => {
    const first = topic.source(subscription).subscribe();
    const second = topic.source(subscription).subscribe();
    await eventually(() => expect(provider.observers.has('plug')).toBe(true));
    first.unsubscribe();
    expect(provider.observers.has('plug')).toBe(true);
    second.unsubscribe();
    expect(provider.observers.has('plug')).toBe(false);
  });

  it('tells what needs attention when the provider describes the device anew, and only then', async () => {
    const seen: Record<string, unknown>[] = [];
    const listening = topic.source(subscription).subscribe(({ data }) => seen.push(data as Record<string, unknown>));
    await eventually(() => expect(seen).toHaveLength(1));
    const attention = [{ key: 'jammed', severity: 'danger' as const, text: { en: 'Jammed', de: 'Verklemmt' } }];
    provider.observers.get('plug')?.device({ ...(await provider.describe('plug')), attention } as never);
    await eventually(() => expect(seen.at(-1)).toMatchObject({ attention }));
    provider.set('power', 17);
    await eventually(() => expect(seen).toHaveLength(3));
    expect(seen.at(-1)).not.toHaveProperty('attention');
    listening.unsubscribe();
  });

  describe('the health it tells', () => {
    const listen = () => {
      const seen: Record<string, unknown>[] = [];
      const listening = topic.source(subscription).subscribe(({ data }) => seen.push(data as Record<string, unknown>));
      const told = () => seen.filter(({ eventType }) => eventType === 'values');
      return { listening, told };
    };

    it('is nothing before the provider said anything about the device', async () => {
      provider.connected = false;
      const { listening, told } = listen();
      await eventually(() => expect(provider.observers.has('plug')).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, DEVICE_LIVE_BATCH_MS * 2));
      expect(told()).toEqual([]);
      provider.reconnect();
      await eventually(() => expect(told()).toHaveLength(1));
      expect(told()[0]).toMatchObject({ name: expect.any(String), health: { state: 'reachable' }, interrupted: null });
      listening.unsubscribe();
    });

    it('is what the provider reported last, also while it is not heard: the old description is older', async () => {
      const { listening, told } = listen();
      await eventually(() => expect(told()).toHaveLength(1));
      provider.health('unreachable', 'device_unreachable');
      await eventually(() => expect(told().at(-1)).toMatchObject({ health: { state: 'unreachable' } }));
      provider.disconnect();
      await eventually(() =>
        expect(told().at(-1)).toMatchObject({ health: { state: 'unreachable' }, interrupted: 'disconnected' }),
      );
      listening.unsubscribe();
    });

    it('is unknown once the provider is gone, not what the device was last', async () => {
      const { listening, told } = listen();
      await eventually(() => expect(told()).toHaveLength(1));
      expect(told()[0]).toMatchObject({ health: { state: 'reachable' } });
      unregister();
      await eventually(() => expect(told().at(-1)).toMatchObject({ health: { state: 'unknown' } }));
      listening.unsubscribe();
    });
  });
});
