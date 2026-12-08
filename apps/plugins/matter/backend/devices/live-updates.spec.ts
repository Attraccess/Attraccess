// The live topics: "changed" signals only, authorized on every subscribe, coalesced per window. The device list's topic
// also tells when a battery or an alarm its chips and the Batteries tab show may have changed, at most every few
// seconds.
import type { AuthenticatedUser, PluginContext, PluginLiveTopic } from '@attraccess/plugins-backend-sdk';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CLUSTER } from '../../shared/profiles';
import { MATTER_DEVICES_READ } from '../permission-keys';
import { MatterChangeBus } from './change-bus';
import {
  LIVE_COALESCE_MS,
  MatterLiveUpdatesService,
  OVERVIEW_CLUSTERS,
  OVERVIEW_COALESCE_MS,
  type MatterLiveSignal,
} from './live-updates.service';

const user = (...keys: string[]) => ({ effectivePermissions: new Set(keys) }) as unknown as AuthenticatedUser;
const reader = user(MATTER_DEVICES_READ);

function setup() {
  const topics = new Map<string, PluginLiveTopic<MatterLiveSignal>>();
  const unregister = jest.fn();
  const context = {
    logger: { warn: jest.fn() },
    liveUpdates: {
      register: (definition: PluginLiveTopic<MatterLiveSignal>) => {
        topics.set(definition.topic, definition);
        return unregister;
      },
    },
  } as unknown as PluginContext;
  const bus = new MatterChangeBus();
  const service = new MatterLiveUpdatesService(context, bus);
  service.onModuleInit();
  /** The signals one subscriber of the topic receives. */
  const follow = (topic: string, identifier?: string) => {
    const received: MatterLiveSignal[] = [];
    const definition = topics.get(topic) as PluginLiveTopic<MatterLiveSignal>;
    const subscription = definition.source({ topic, identifier }, reader).subscribe(({ data }) => received.push(data));
    return { received, stop: () => subscription.unsubscribe() };
  };
  return { topics, bus, service, follow, unregister, context };
}

describe('the Matter live topics', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('authorizes every subscription and checks the identifier', async () => {
    const { topics } = setup();
    const authorize = (topic: string, identifier: string | undefined, who: AuthenticatedUser) =>
      topics.get(topic)?.authorize({ topic, identifier }, who);
    expect(() => authorize('devices', undefined, user())).toThrow(ForbiddenException);
    expect(() => authorize('devices', undefined, reader)).not.toThrow();
    expect(() => authorize('device-state', '5-1', user())).toThrow(ForbiddenException);
    expect(() => authorize('device-state', '5-1', reader)).not.toThrow();
    for (const malformed of [undefined, '5', '5-1-2', 'x-1', '5-x']) {
      expect(() => authorize('device-state', malformed, reader)).toThrow(NotFoundException);
    }
    expect(() => authorize('device-health', '5', user())).toThrow(ForbiddenException);
    expect(() => authorize('device-health', 'x', reader)).toThrow(NotFoundException);
    expect(() => authorize('device-health', '5', reader)).not.toThrow();
  });

  it('signals an endpoint’s state and a node’s health and history on their own topics, once per window', () => {
    const { bus, follow } = setup();
    const state = follow('device-state', '5-1');
    const health = follow('device-health', '5');
    bus.stateChanged('5', 1);
    bus.stateChanged('5', 1, CLUSTER.onOff);
    bus.stateChanged('5', 2);
    bus.historyChanged(['4242:5']);
    jest.advanceTimersByTime(LIVE_COALESCE_MS);
    expect(state.received).toEqual([{ changed: 'state', nodeId: '5', endpointId: 1 }]);
    expect(health.received).toEqual([{ changed: 'history', nodeId: '5' }]);
    state.stop();
    health.stop();
  });

  it('tells the device list about batteries and alarms at most once per overview window', () => {
    const { bus, follow } = setup();
    const devices = follow('devices');
    // A lamp switching is not something the list's chips show.
    bus.stateChanged('5', 1, CLUSTER.onOff);
    bus.stateChanged('5', 1);
    jest.advanceTimersByTime(OVERVIEW_COALESCE_MS);
    expect(devices.received).toEqual([]);

    bus.stateChanged('5', 1, CLUSTER.powerSource);
    bus.stateChanged('6', 1, CLUSTER.smokeCoAlarm);
    bus.historyChanged(['4242:7']);
    jest.advanceTimersByTime(OVERVIEW_COALESCE_MS - 1);
    expect(devices.received).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(devices.received).toEqual([{ changed: 'overview' }]);

    // The list itself still changes within a second.
    bus.inventoryChanged();
    jest.advanceTimersByTime(LIVE_COALESCE_MS);
    expect(devices.received).toEqual([{ changed: 'overview' }, { changed: 'inventory' }]);
    devices.stop();
  });

  it('watches the battery and every alarm cluster, nothing else', () => {
    expect(OVERVIEW_CLUSTERS).toEqual(
      new Set([
        CLUSTER.powerSource,
        CLUSTER.smokeCoAlarm,
        CLUSTER.booleanState,
        CLUSTER.valveConfigurationAndControl,
        CLUSTER.doorLock,
      ]),
    );
  });

  it('registers nothing on a host without live updates, and unregisters on shutdown', () => {
    const { service, unregister } = setup();
    service.onModuleDestroy();
    expect(unregister).toHaveBeenCalledTimes(3);
    const context = { logger: { warn: jest.fn() } } as unknown as PluginContext;
    new MatterLiveUpdatesService(context, new MatterChangeBus()).onModuleInit();
    expect(context.logger.warn).toHaveBeenCalled();
  });
});
