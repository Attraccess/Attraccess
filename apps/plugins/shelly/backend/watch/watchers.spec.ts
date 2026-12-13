import { ADDRESS, ShellyRig } from '../testing/shelly-rig.test-utils';
import { FakeShelly, until } from '../testing/fake-shelly.test-utils';
import { OtherDeviceError } from '../devices/identity';
import { Gen1Watcher } from './gen1-watcher';
import { Gen2Watcher, type Gen2Timing } from './gen2-watcher';

const FAST = { heartbeatMs: 40, retryMinMs: 10 };

let fake: FakeShelly;
let rig: ShellyRig;
const statuses: unknown[] = [];
const events: unknown[] = [];
const onUnavailable = jest.fn();
const stops: (() => void)[] = [];

async function setup(generation: number) {
  fake = await FakeShelly.start(generation);
  rig = new ShellyRig();
  statuses.length = 0;
  events.length = 0;
  onUnavailable.mockReset();
  return rig.add(fake, { contact: false });
}

afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  rig.stop();
  await fake.stop();
});

/** A watcher of the device with short waits. */
async function watcher(timing: Partial<Gen2Timing> = {}) {
  const device = await rig.registry.findByHardwareId(fake.mac);
  if (!device) throw new Error('no device');
  const context = {
    device,
    credentials: rig.credentials,
    events: {
      onStatus: (status: unknown) => void statuses.push(status),
      onEvent: (event: unknown) => void events.push(event),
      onUnavailable,
    },
    log: jest.fn(),
  };
  const created =
    device.generation === 1
      ? new Gen1Watcher(context, rig.sessions, rig.deviceApi, 10)
      : new Gen2Watcher(context, rig.sessions, { ...FAST, ...timing });
  stops.push(() => created.stop());
  created.start();
  return { ...context, stop: () => created.stop() };
}

const powers = () => (statuses as { 'switch:0': { apower: number } }[]).map((status) => status['switch:0'].apower);

const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

describe('watching a Gen2+ device', () => {
  it('reports the baseline and each partial change on one connection', async () => {
    await setup(2);
    fake.status = { 'switch:0': { output: false, apower: 0 } };
    await watcher({ heartbeatMs: 60_000 });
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
    fake.notify({ 'switch:0': { apower: 1 } }, 'NotifyFullStatus');
    await until(() => statuses.length === 4, 'the full status');
    expect(statuses[3]).toEqual({ ts: 1, 'switch:0': { apower: 1 } });
  });

  it('corrects a missed change with the next heartbeat', async () => {
    await setup(2);
    await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    fake.status = { 'switch:0': { output: true } };
    await until(() => statuses.at(-1) !== statuses[0], 'the heartbeat');
    expect(statuses.at(-1)).toEqual(fake.status);
    expect(fake.connections).toBe(1);
  });

  it('keeps a change that arrives together with the answer to a heartbeat', async () => {
    await setup(2);
    fake.status = { 'switch:0': { apower: 10 } };
    await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    fake.changeAfterReply = { 'switch:0': { apower: 150 } };
    await until(() => powers().includes(150), 'the change');
    await settle();
    expect(powers().filter((power, index, all) => power !== all[index - 1])).toEqual([10, 150]);
  });

  it('reports nothing more from a connection it has given up', async () => {
    await setup(2);
    fake.status = { 'switch:0': { apower: 10 } };
    await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    fake.changeAfterReply = { 'switch:0': { apower: 150 } };
    fake.answersError = true;
    await until(() => onUnavailable.mock.calls.length, 'the failed heartbeat');
    await settle();
    expect(powers()).not.toContain(150);
  });

  it('takes what the device reports before its full status as part of the baseline', async () => {
    await setup(2);
    fake.silent = true;
    await watcher();
    await until(() => fake.frames.length, 'the request');
    fake.notify({ 'switch:0': { apower: 5 } });
    await settle();
    expect(statuses).toEqual([]);
  });

  it('finds out that a connection is dead, and connects again', async () => {
    await setup(2);
    await watcher({ requestTimeoutMs: 1000 });
    await until(() => statuses.length === 1, 'the baseline');
    fake.silent = true;
    await until(() => onUnavailable.mock.calls.length, 'the missing answer');
    fake.silent = false;
    await until(() => fake.connections >= 2 && statuses.length > 1, 'the new baseline');
  });

  it('reports the pushes of a button, but none from before the baseline', async () => {
    await setup(2);
    fake.status = { 'input:0': { id: 0, state: null } };
    await watcher({ heartbeatMs: 60_000 });
    await until(() => statuses.length === 1, 'the baseline');
    fake.push('input:0', 'btn_down');
    fake.push('input:0', 'double_push');
    await until(() => events.length, 'the push');
    expect(events).toEqual([{ part: 'input:0', event: 'double', reported: 'double_push' }]);
  });

  it('takes nothing from another device that got the address', async () => {
    await setup(2);
    const mac = fake.mac;
    const { device } = await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    fake.mac = '112233445566';
    fake.disconnectAll();
    await until(() => onUnavailable.mock.calls.some(([error]) => error instanceof OtherDeviceError), 'the stranger');
    const before = statuses.length;
    await settle();
    expect(statuses).toHaveLength(before);
    expect(device.hardwareId).toBe(mac);
  });

  it('ends for good when it is stopped', async () => {
    await setup(2);
    const { stop } = await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    stop();
    await until(() => fake.openConnections === 0, 'the connection to end');
    await settle();
    expect(fake.connections).toBe(1);
  });

  it('is unavailable while the connection is lost, and connects again', async () => {
    await setup(2);
    await watcher();
    await until(() => statuses.length === 1, 'the baseline');
    fake.disconnectAll();
    await until(() => fake.connections === 2 && fake.openConnections === 1, 'the new connection');
    expect(onUnavailable).toHaveBeenCalled();
    await until(() => statuses.length > 1, 'the new baseline');
  });

  it('waits longer after each try that gets no status, also when the device accepts the connection', async () => {
    await setup(2);
    fake.answersError = true;
    const { log } = await watcher();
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
    await rig.registry.saveAdminPassword(device.id, { encrypted: 'enc(secret)', username: 'admin' });
    await watcher();
    await until(() => statuses.length === 1, 'the baseline');

    fake.password = 'changed';
    fake.disconnectAll();
    await until(() => onUnavailable.mock.calls.length, 'the lost connection');
    await until(() => fake.connections === 2, 'the next try');
    await until(() => fake.openConnections === 0, 'it to be given up');
    expect((await rig.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
    const tried = fake.frames.length;
    await settle();
    expect(fake.frames).toHaveLength(tried);
  });

  it('does not try without a password once the device asked for one', async () => {
    const device = await setup(2);
    fake.password = 'secret';
    await watcher();
    await until(() => fake.frames.length === 2 && fake.openConnections === 0, 'the refusal');
    await settle();
    expect(fake.frames.map(({ method }) => method)).toEqual(['Shelly.GetDeviceInfo', 'Shelly.GetStatus']);
    expect((await rig.registry.findById(device.id))?.authState).toBe('required');
  });
});

describe('watching a Gen1 device', () => {
  it('asks nothing more while a request is open, nor after it is stopped', async () => {
    await setup(1);
    const { stop } = await watcher();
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
    await setup(1);
    fake.status = { relays: [{ ison: true }] };
    await watcher();
    await until(() => statuses.length >= 3, 'some polls');
    expect(new Set(fake.httpRequests)).toEqual(new Set(['/shelly', '/status']));
    expect(fake.connections).toBe(0);

    rig.cutOff();
    await until(() => onUnavailable.mock.calls.length, 'the failure');
    const before = statuses.length;
    rig.network[ADDRESS] = fake;
    await until(() => statuses.length > before, 'the device to answer again');
  });

  it('uses Basic authentication, and stops when the password is rejected', async () => {
    const device = await setup(1);
    fake.password = 'secret';
    await rig.registry.saveAdminPassword(device.id, { encrypted: 'enc(secret)', username: 'admin' });
    const { log } = await watcher();
    await until(() => statuses.length, 'a poll');
    fake.password = 'changed';
    await until(() => onUnavailable.mock.calls.length, 'the refusal');
    const polls = fake.httpRequests.length;
    await settle();
    expect(fake.httpRequests).toHaveLength(polls);
    expect(log).toHaveBeenCalledTimes(1);
    expect((await rig.registry.findById(device.id))?.adminPasswordState).toBe('rejected');
  });
});
