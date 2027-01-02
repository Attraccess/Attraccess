import { MqttServerChangedEvent } from '../mqtt-server-changed.event';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import { MqttServerUpdateChecks } from '../mqtt-server-update-checks';
import { MqttServerService } from './mqtt-server.service';

const ACTOR = { id: 1, authenticationMethod: 'session' as const };
const audit = { record: jest.fn() };

describe('MqttServerService change events', () => {
  const emit = jest.fn();
  let store: FakeMqttServerStore;
  let service: MqttServerService;
  let checks: MqttServerUpdateChecks;
  const bus = { on: jest.fn(), broadcast: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    audit.record.mockResolvedValue({ status: 'recorded' });
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: 'old', port: 1883 });
    checks = new MqttServerUpdateChecks();
    service = new MqttServerService(
      store,
      { encrypt: (value: string) => `enc:${value}`, decryptIfEncrypted: (value: string) => value } as never,
      { mqttServersTotal: { inc: jest.fn(), dec: jest.fn() } } as never,
      { emit } as never,
      audit as never,
      checks,
      { bus } as never,
    );
    service.onModuleInit();
  });

  it('tells the other API instances, which hold connections of their own', async () => {
    await service.update(1, { clientIdMode: 'with_server_name', clientId: 'workshop' }, ACTOR);
    await service.remove(1, ACTOR);
    expect(bus.broadcast.mock.calls).toEqual([
      ['mqtt.server-changed', { id: 1 }],
      ['mqtt.server-changed', { id: 1 }],
    ]);
  });

  it('announces a change made on another API instance here, without passing it on again', () => {
    const [type, handler] = bus.on.mock.calls[0];
    expect(type).toBe('mqtt.server-changed');
    handler({ id: 1 });
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
    expect(bus.broadcast).not.toHaveBeenCalled();
  });

  it('announces an update after it was saved, so connections with old settings close', async () => {
    const save = jest.spyOn(store, 'updateServer');
    await service.update(1, { host: 'new' } as never, ACTOR);
    expect(save).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(emit.mock.invocationCallOrder[0]);
    expect((await store.findServer(1))?.host).toBe('new');
  });

  it('announces nothing for a change that keeps the connection settings', async () => {
    await service.update(1, { name: 'Renamed', defaultPublishQos: 1 } as never, ACTOR);
    expect(await store.findServer(1)).toMatchObject({ name: 'Renamed', defaultPublishQos: 1 });
    expect(emit).not.toHaveBeenCalled();
    expect(bus.broadcast).not.toHaveBeenCalled();
  });

  it('announces a new password and stores it encrypted', async () => {
    await service.update(1, { password: 'secret' } as never, ACTOR);
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
    expect((await store.findServer(1))?.password).toBe('enc:secret');
  });

  it('keeps the stored encrypted password as it is when the update has none', async () => {
    await store.updateServer(1, { password: 'enc:stored' });
    const save = jest.spyOn(store, 'updateServer');
    await service.update(1, { name: 'Renamed', host: 'new' } as never, ACTOR);
    expect(save).toHaveBeenCalledWith(1, expect.objectContaining({ password: undefined }));
    expect((await store.findServer(1))?.password).toBe('enc:stored');
  });

  it('clears the stored password for an empty one', async () => {
    await store.updateServer(1, { password: 'enc:stored' });
    await service.update(1, { password: '' } as never, ACTOR);
    expect((await store.findServer(1))?.password).toBeNull();
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
  });

  it('announces a new client id, which the SCADA feed connects with', async () => {
    await service.update(1, { clientId: 'workshop' }, ACTOR);
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
  });

  it.each([
    { clientIdMode: 'with_server_name' as const },
    { clientIdMode: 'per_server' as const, clientIdsByServer: [{ serverName: 'api-1', clientId: 'one' }] },
  ])('announces another client id mode: $clientIdMode', async (change) => {
    await service.update(1, { clientId: 'workshop' }, ACTOR);
    emit.mockClear();
    await service.update(1, change, ACTOR);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('announces an edited list and another name position while the mode stays', async () => {
    const entry = (clientId: string) => [{ serverName: 'api-1', clientId }];
    await service.update(1, { clientIdMode: 'per_server', clientIdsByServer: entry('one') }, ACTOR);
    emit.mockClear();
    await service.update(1, { clientIdsByServer: entry('two') }, ACTOR);
    expect(emit).toHaveBeenCalledTimes(1);

    await service.update(1, { clientIdMode: 'with_server_name', clientId: 'workshop' }, ACTOR);
    emit.mockClear();
    await service.update(1, { clientIdNamePosition: 'before' }, ACTOR);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('checks an edit with the client ID that a new mode leaves, not the saved one', async () => {
    await service.update(1, { clientId: 'workshop' }, ACTOR);
    const check = jest.fn().mockResolvedValue(undefined);
    checks.register(check);
    await service.update(1, { clientIdMode: 'automatic' }, ACTOR);
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ clientIdMode: 'automatic', clientId: null }));
  });

  it('announces nothing when the same list comes back with its keys in another order', async () => {
    const clientIdMode = 'per_server' as const;
    await service.update(1, { clientIdMode, clientIdsByServer: [{ serverName: 'api-1', clientId: 'one' }] }, ACTOR);
    emit.mockClear();
    await service.update(1, { clientIdMode, clientIdsByServer: [{ clientId: 'one', serverName: 'api-1' }] }, ACTOR);
    expect(emit).not.toHaveBeenCalled();
  });

  it('saves, announces and records nothing when a check refuses the edit', async () => {
    const save = jest.spyOn(store, 'updateServer');
    const check = jest.fn().mockRejectedValue(new Error('refused'));
    checks.register(check);

    await expect(service.update(1, { host: 'new' } as never, ACTOR)).rejects.toThrow('refused');

    expect(check).toHaveBeenCalledWith(expect.objectContaining({ id: 1, host: 'new' }));
    expect(save).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect((await store.findServer(1))?.host).toBe('old');
  });

  it('deletes, announces and records nothing when a check refuses the removal', async () => {
    const check = jest.fn().mockRejectedValue(new Error('used'));
    checks.registerRemoval(check);
    await expect(service.remove(1, ACTOR)).rejects.toThrow('used');
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ id: 1, name: 'Broker' }));
    expect(await store.findServer(1)).not.toBeNull();
    expect(emit).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('announces a new default QoS of subscriptions', async () => {
    await service.update(1, { defaultSubscribeQos: 2 } as never, ACTOR);
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
  });

  it('announces a deletion', async () => {
    await service.remove(1, ACTOR);
    expect(await store.findServer(1)).toBeNull();
    expect(emit).toHaveBeenCalledWith(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
  });

  it('announces nothing when the server does not exist', async () => {
    await expect(service.update(9, {} as never, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(service.remove(9, ACTOR)).rejects.toMatchObject({ status: 404 });
    expect(emit).not.toHaveBeenCalled();
  });
});
