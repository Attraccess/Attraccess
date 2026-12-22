import { Logger } from '@nestjs/common';
import { ClusterService } from '../../cluster/cluster.service';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import type { MqttClientService } from '../mqtt-client.service';
import type { MqttConnectionState } from '../mqtt-connection-state';
import {
  MQTT_STATES_REQUEST,
  MQTT_STATES_TIMEOUT_MS,
  MQTT_STATUS_CACHE_MS,
  MqttServerStatusService,
} from './mqtt-server-status.service';

const connected: MqttConnectionState = { state: 'connected', since: '2026-12-20T10:00:00.000Z', lastError: null };
const failed: MqttConnectionState = { state: 'error', since: '2026-12-20T10:01:00.000Z', lastError: 'ECONNREFUSED' };

describe('MqttServerStatusService', () => {
  let store: FakeMqttServerStore;
  let own: Record<number, MqttConnectionState>;
  let cluster: ClusterService;

  const build = () =>
    new MqttServerStatusService(store, { connectionStatesInUse: () => own } as unknown as MqttClientService, cluster);

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'A', host: 'a', port: 1883 });
    await store.createServer({ name: 'B', host: 'b', port: 1883 });
    own = {};
    cluster = ClusterService.local();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('lists every server, the unused ones as not in use (single instance)', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    expect(await service.statuses()).toEqual({
      '1': connected,
      '2': { state: 'not_in_use', since: null, lastError: null },
    });
  });

  it('takes the worst state over the instances, with the error of the instance that has it', async () => {
    own = { 1: connected, 2: connected };
    const service = build();
    service.onModuleInit();
    jest.spyOn(cluster.instances, 'live').mockResolvedValue([cluster.instanceId, 'other']);
    const request = jest.spyOn(cluster.bus, 'request');
    request.mockImplementation(async (instanceId: string) =>
      instanceId === 'other' ? { 1: failed } : { 1: connected, 2: connected },
    );
    const statuses = await service.statuses();
    expect(statuses['1']).toEqual(failed);
    expect(statuses['2']).toEqual(connected);
    expect(request).toHaveBeenCalledWith('other', MQTT_STATES_REQUEST, null, MQTT_STATES_TIMEOUT_MS);
    expect(MQTT_STATES_TIMEOUT_MS).toBeLessThanOrEqual(2_000);
  });

  it('ignores an instance that does not answer and warns', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    jest.spyOn(cluster.instances, 'live').mockResolvedValue([cluster.instanceId, 'slow']);
    jest.spyOn(cluster.bus, 'request').mockImplementation(async (instanceId: string) => {
      if (instanceId === 'slow') throw new Error('timed out');
      return { 1: connected };
    });
    expect((await service.statuses())['1'].state).toBe('connected');
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('slow'));
  });

  it('answers with this instance alone when the instance list fails (Valkey down), warning once', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    jest.spyOn(cluster.instances, 'live').mockRejectedValue(new Error('Connection is closed.'));
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });

    expect((await service.statuses())['1']).toEqual(connected);
    jest.advanceTimersByTime(MQTT_STATUS_CACHE_MS);
    expect((await service.statuses())['1']).toEqual(connected);
    expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('Connection is closed.'));
  });

  it('shares one round over the instances between callers and keeps its answer for a moment', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    const live = jest.spyOn(cluster.instances, 'live');
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });

    const [first, second] = await Promise.all([service.statuses(), service.statuses()]);
    expect(second).toBe(first);
    expect(live).toHaveBeenCalledTimes(1);

    own = { 1: failed };
    jest.advanceTimersByTime(MQTT_STATUS_CACHE_MS - 1);
    expect((await service.statuses())['1']).toEqual(connected);
    expect(live).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    expect((await service.statuses())['1']).toEqual(failed);
    expect(live).toHaveBeenCalledTimes(2);
  });

  it('warns about a silent instance once per outage', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    jest.spyOn(cluster.instances, 'live').mockResolvedValue([cluster.instanceId, 'slow']);
    let slowAnswers = false;
    jest.spyOn(cluster.bus, 'request').mockImplementation(async (instanceId: string) => {
      if (instanceId === 'slow' && !slowAnswers) throw new Error('timed out');
      return { 1: connected };
    });
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    const poll = async () => {
      jest.advanceTimersByTime(MQTT_STATUS_CACHE_MS);
      await service.statuses();
    };

    await poll();
    await poll();
    await poll();
    expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);

    slowAnswers = true;
    await poll();
    expect(Logger.prototype.log).toHaveBeenCalledWith(expect.stringContaining('slow answers again'));
    slowAnswers = false;
    await poll();
    expect(Logger.prototype.warn).toHaveBeenCalledTimes(2);
  });

  it('leaves out an instance of an older version that does not know the request, quietly', async () => {
    own = { 1: connected };
    const service = build();
    service.onModuleInit();
    jest.spyOn(cluster.instances, 'live').mockResolvedValue([cluster.instanceId, 'older']);
    jest.spyOn(cluster.bus, 'request').mockImplementation(async (instanceId: string) => {
      if (instanceId === 'older') throw new Error(`No handler for cluster request ${MQTT_STATES_REQUEST}`);
      return { 1: connected };
    });

    expect((await service.statuses())['1']).toEqual(connected);
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });
});
