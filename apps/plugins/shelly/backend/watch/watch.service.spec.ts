import { createInMemoryPluginStorage, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyHttpClient } from '../communication/http-client';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { DeviceRegistryService } from '../devices/registry/service';
import { shellyStorage } from '../devices/registry/storage';
import { FakeShelly, fetchVia, until } from '../testing/fake-shelly.test-utils';
import { Gen1Watcher } from './gen1-watcher';
import { Gen2Watcher, type Gen2Timing } from './gen2-watcher';
import { ShellyDeviceWatchService } from './watch.service';

const FAST = { heartbeatMs: 40, retryMinMs: 10 };
const realFetch = global.fetch;

let fake: FakeShelly;
let registry: DeviceRegistryService;
let credentials: DeviceCredentialsService;
let deviceApi: ShellyDeviceApiService;
let watch: ShellyDeviceWatchService;
const statuses: unknown[] = [];
const onUnavailable = jest.fn();
const stops: (() => void)[] = [];

async function setup(generation: number) {
  fake = await FakeShelly.start(generation);
  global.fetch = fetchVia({ '192.0.2.7': fake });
  const storage = createInMemoryPluginStorage(shellyStorage);
  const context = {
    storage: storage.storage,
    logger: { warn: jest.fn() },
    secrets: {
      encrypt: (plain: string) => `enc(${plain})`,
      decrypt: (cipher: string) => cipher.slice(4, -1),
    },
  } as unknown as PluginContext;
  registry = new DeviceRegistryService(context);
  deviceApi = new ShellyDeviceApiService(new ShellyHttpClient());
  credentials = new DeviceCredentialsService(context, registry, deviceApi);
  watch = new ShellyDeviceWatchService(context, registry, credentials, deviceApi);
  watch.rpcUrl = (address) => (address === '192.0.2.7' ? fake.rpcUrl : 'ws://127.0.0.1:1/rpc');
  statuses.length = 0;
  onUnavailable.mockReset();
  watch.listen({ onStatus: (_device, { status }) => statuses.push(status), onUnavailable });
  return registry.create({
    name: 'Saw',
    ipAddress: '192.0.2.7',
    generation,
    model: null,
    authState: 'none',
    lastProbeAt: null,
    lastProbeError: null,
  });
}

afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  watch.onModuleDestroy();
  global.fetch = realFetch;
  await fake.stop();
});

/** A watcher of the device with short waits. */
async function watcher(id: number, kind: 'gen1' | 'gen2', timing: Partial<Gen2Timing> = {}) {
  const device = await registry.findById(id);
  if (!device) throw new Error('no device');
  const context = {
    device: { ...device, generation: device.generation ?? 0 },
    credentials,
    events: { onStatus: ({ status }: { status: unknown }) => void statuses.push(status), onUnavailable },
    log: jest.fn(),
  };
  const created =
    kind === 'gen1'
      ? new Gen1Watcher(context, deviceApi, 10)
      : new Gen2Watcher(context, fake.rpcUrl, { ...FAST, ...timing });
  stops.push(() => created.stop());
  created.start();
  return { ...context, stop: () => created.stop() };
}

const powers = () => (statuses as { 'switch:0': { apower: number } }[]).map((status) => status['switch:0'].apower);

const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

describe('watching a Gen2+ device', () => {
  it('reports the baseline and each partial change on one connection', async () => {
    const device = await setup(2);
    fake.status = { 'switch:0': { output: false, apower: 0 } };
    await watch.watch(new Set([device.id]));
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length === 1, 'the baseline');
    fake.notify({ 'switch:0': { output: true } });
    fake.notify({ 'switch:0': { apower: 7 } });
    await until(() => statuses.length === 3, 'the changes');
    expect(statuses).toEqual([
      { 'switch:0': { output: false, apower: 0 } },
      expect.objectContaining({ 'switch:0': { output: true, apower: 0 } }),
      expect.objectContaining({ 'switch:0': { output: true, apower: 7 } }),
    ]);
    expect(fake.connections).toBe(1);
    expect(watch.latest(device.id)?.observation.status).toBe(statuses[2]);
    fake.notify({ 'switch:0': { apower: 1 } }, 'NotifyFullStatus');
    await until(() => statuses.length === 4, 'the full status');
    expect(statuses[3]).toEqual({ ts: 1, 'switch:0': { apower: 1 } });
  });

  it('corrects a missed change with the next heartbeat', async () => {
    const device = await setup(2);
    await watcher(device.id, 'gen2');
    await until(() => statuses.length === 1, 'the baseline');
    fake.status = { 'switch:0': { output: true } };
    await until(() => statuses.at(-1) !== statuses[0], 'the heartbeat');
    expect(statuses.at(-1)).toEqual(fake.status);
    expect(fake.connections).toBe(1);
  });

  it('keeps a change that arrives together with the answer to a heartbeat', async () => {
    const device = await setup(2);
    fake.status = { 'switch:0': { apower: 10 } };
    await watcher(device.id, 'gen2');
    await until(() => statuses.length === 1, 'the baseline');
    fake.changeAfterReply = { 'switch:0': { apower: 150 } };
    await until(() => powers().includes(150), 'the change');
    await settle();
    expect(powers().filter((power, index, all) => power !== all[index - 1])).toEqual([10, 150]);
  });

  it('reports nothing more from a connection it has given up', async () => {
    const device = await setup(2);
    fake.status = { 'switch:0': { apower: 10 } };
    await watcher(device.id, 'gen2');
    await until(() => statuses.length === 1, 'the baseline');
    fake.changeAfterReply = { 'switch:0': { apower: 150 } };
    fake.answersError = true;
    await until(() => onUnavailable.mock.calls.length, 'the failed heartbeat');
    await settle();
    expect(powers()).not.toContain(150);
  });

  it('takes what the device reports before its full status as part of the baseline', async () => {
    const device = await setup(2);
    fake.silent = true;
    await watcher(device.id, 'gen2');
    await until(() => fake.frames.length, 'the request');
    fake.notify({ 'switch:0': { apower: 5 } });
    await settle();
    expect(statuses).toEqual([]);
  });

  it('finds out that a connection is dead, and connects again', async () => {
    const device = await setup(2);
    await watcher(device.id, 'gen2', { requestTimeoutMs: 1000 });
    await until(() => statuses.length === 1, 'the baseline');
    fake.silent = true;
    await until(() => onUnavailable.mock.calls.length, 'the missing answer');
    fake.silent = false;
    await until(() => fake.connections >= 2 && statuses.length > 1, 'the new baseline');
  });

  it('ends for good when it is stopped', async () => {
    const device = await setup(2);
    const { stop } = await watcher(device.id, 'gen2');
    await until(() => statuses.length === 1, 'the baseline');
    stop();
    await until(() => fake.openConnections === 0, 'the connection to end');
    await settle();
    expect(fake.connections).toBe(1);
  });

  it('is unavailable while the connection is lost, and connects again', async () => {
    const device = await setup(2);
    await watcher(device.id, 'gen2');
    await until(() => statuses.length === 1, 'the baseline');
    fake.disconnectAll();
    await until(() => fake.connections === 2 && fake.openConnections === 1, 'the new connection');
    expect(onUnavailable).toHaveBeenCalled();
    await until(() => statuses.length > 1, 'the new baseline');
  });

  it('waits longer after each try that gets no status, also when the device accepts the connection', async () => {
    const device = await setup(2);
    fake.answersError = true;
    const { log } = await watcher(device.id, 'gen2');
    await until(() => fake.connections === 2, 'the second try');
    // With pauses of at least 7.5, 15, 30, 60 and 120 ms there is no room for more than a few tries.
    await settle(100);
    expect(fake.connections).toBeLessThanOrEqual(5);
    expect(log).toHaveBeenCalledTimes(1);
    fake.answersError = false;
    await until(() => statuses.length, 'the baseline');
  });

  it('works with the stored password, and stops when the device rejects it', async () => {
    const device = await setup(2);
    fake.password = 'secret';
    await registry.saveAdminPassword(device.id, { encrypted: 'enc(secret)', username: 'admin' });
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length === 1, 'the baseline');

    fake.password = 'changed';
    fake.disconnectAll();
    await until(() => onUnavailable.mock.calls.length, 'the lost connection');
    await until(() => fake.connections === 2, 'the next try');
    await until(() => fake.openConnections === 0, 'it to be given up');
    expect((await registry.findById(device.id))?.adminPasswordState).toBe('rejected');
    const tried = fake.frames.length;
    await settle();
    expect(fake.frames).toHaveLength(tried);

    // A new password starts over, without waiting for anything else.
    await registry.saveAdminPassword(device.id, { encrypted: 'enc(changed)', username: 'admin' });
    await until(() => statuses.length === 2, 'the new baseline');
  });

  it('does not try without a password once the device asked for one', async () => {
    const device = await setup(2);
    fake.password = 'secret';
    await watcher(device.id, 'gen2');
    await until(() => fake.frames.length === 1 && fake.openConnections === 0, 'the refusal');
    await settle();
    expect(fake.frames).toHaveLength(1);
    expect((await registry.findById(device.id))?.authState).toBe('required');
  });
});

describe('watching a Gen1 device', () => {
  it('asks nothing more while a request is open, nor after it is stopped', async () => {
    const device = await setup(1);
    const { stop } = await watcher(device.id, 'gen1');
    await until(() => statuses.length, 'a poll');
    fake.silent = true;
    const polls = fake.httpRequests.length;
    await until(() => fake.httpRequests.length > polls, 'the open request');
    await settle();
    expect(fake.httpRequests).toHaveLength(polls + 1);
    stop();
    fake.releaseHttp();
    await settle();
    expect(fake.httpRequests).toHaveLength(polls + 1);
  });

  it('polls, and starts over after a failure', async () => {
    const device = await setup(1);
    fake.status = { relays: [{ ison: true }] };
    await watcher(device.id, 'gen1');
    await until(() => statuses.length >= 3, 'some polls');
    expect(new Set(fake.httpRequests)).toEqual(new Set(['/status']));
    expect(fake.connections).toBe(0);

    global.fetch = fetchVia({});
    await until(() => onUnavailable.mock.calls.length, 'the failure');
    const before = statuses.length;
    global.fetch = realFetch;
    global.fetch = fetchVia({ '192.0.2.7': fake });
    await until(() => statuses.length > before, 'the device to answer again');
  });

  it('uses Basic authentication, and stops when the password is rejected', async () => {
    const device = await setup(1);
    fake.password = 'secret';
    await registry.saveAdminPassword(device.id, { encrypted: 'enc(secret)', username: 'admin' });
    const { log } = await watcher(device.id, 'gen1');
    await until(() => statuses.length, 'a poll');
    fake.password = 'changed';
    await until(() => onUnavailable.mock.calls.length, 'the refusal');
    const polls = fake.httpRequests.length;
    await settle();
    expect(fake.httpRequests).toHaveLength(polls);
    expect(log).toHaveBeenCalledTimes(1);
    expect((await registry.findById(device.id))?.adminPasswordState).toBe('rejected');
  });
});

describe('which devices are watched', () => {
  it('contacts none that nobody asked for, and lets go of the others', async () => {
    const device = await setup(2);
    await watch.watch(new Set());
    await settle(20);
    expect(fake.connections).toBe(0);
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length, 'the baseline');
    await watch.watch(new Set());
    await until(() => fake.openConnections === 0, 'the connection to end');
    expect(watch.latest(device.id)).toBeNull();
    await settle(20);
    expect(fake.connections).toBe(1);
  });

  it('ends the connection of a deleted device', async () => {
    const device = await setup(2);
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length, 'the baseline');
    await registry.delete(device.id);
    await until(() => fake.openConnections === 0, 'the connection to end');
  });

  it('talks to a device the way its generation needs after a probe found another one', async () => {
    const device = await setup(2);
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length, 'the baseline');
    const probe = { model: null, authState: 'none' as const, lastProbeAt: null, lastProbeError: null };
    await registry.updateProbe(device.id, { ...probe, generation: 2 });
    await settle(20);
    expect([fake.connections, fake.openConnections]).toEqual([1, 1]);
    expect(onUnavailable).not.toHaveBeenCalled();
    await registry.updateProbe(device.id, { ...probe, generation: 1 });
    // The first status from the new way of asking is a baseline again.
    await until(() => onUnavailable.mock.calls.length, 'the old connection to be given up');
    await until(() => fake.openConnections === 0 && fake.httpRequests.length, 'the first poll');
    await registry.updateProbe(device.id, { ...probe, generation: null });
    await until(() => watch.latest(device.id) === null, 'the poll to end');
  });

  it('ends everything with the plugin', async () => {
    const device = await setup(2);
    await watch.watch(new Set([device.id]));
    await until(() => statuses.length, 'the baseline');
    watch.onModuleDestroy();
    await until(() => fake.openConnections === 0, 'the connection to end');
    await registry.updateAuthState(device.id, 'none');
    await settle(20);
    expect(fake.connections).toBe(1);
  });
});
