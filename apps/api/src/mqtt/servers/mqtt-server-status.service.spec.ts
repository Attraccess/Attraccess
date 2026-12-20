import { Logger } from '@nestjs/common';
import { ClusterService } from '../../cluster/cluster.service';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import type { MqttClientService } from '../mqtt-client.service';
import type { MqttConnectionState } from '../mqtt-connection-state';
import { MQTT_STATES_REQUEST, MqttServerStatusService } from './mqtt-server-status.service';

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
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'A', host: 'a', port: 1883 });
    await store.createServer({ name: 'B', host: 'b', port: 1883 });
    own = {};
    cluster = ClusterService.local();
  });

  afterEach(() => jest.restoreAllMocks());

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
    expect(request).toHaveBeenCalledWith('other', MQTT_STATES_REQUEST, null, expect.any(Number));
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
});
