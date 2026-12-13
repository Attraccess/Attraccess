import type { DeviceActionRequest } from '@attraccess/plugins-backend-sdk';
import { ShellyNetworkError } from '../communication/http-client';
import { FakeShelly } from '../testing/fake-shelly.test-utils';
import { ShellyRig } from '../testing/shelly-rig.test-utils';
import { failedAction, problemOf } from './failures';

const STATUS = {
  1: { relays: [{ ison: true }], rollers: [{ state: 'stop', positioning: true, current_pos: 3 }] },
  2: { 'switch:0': { output: true }, 'cover:0': { state: 'open', pos_control: true, current_pos: 100 } },
};

let fake: FakeShelly;
let rig: ShellyRig;

async function setup(generation: 1 | 2, password: string | null = null) {
  fake = await FakeShelly.start(generation);
  fake.status = STATUS[generation];
  rig = new ShellyRig();
  const device = await rig.add(fake);
  if (password !== null) {
    fake.password = password;
    await rig.registry.saveAdminPassword(device.id, { encrypted: `enc(${password})`, username: 'admin' });
  }
  return device;
}
afterEach(async () => {
  rig.stop();
  await fake.stop();
});

const execute = (part: string, action: string, args: DeviceActionRequest['arguments'] = {}) =>
  rig.provider.execute({
    deviceId: fake.mac,
    part,
    action,
    arguments: args,
    origin: 'flow',
    executionId: '00000000-0000-4000-8000-000000000001',
    correlationId: null,
    flow: null,
  });

describe.each([
  [1, '/relay/0?turn=toggle', '/roller/0?go=to_pos&roller_pos=20'],
  [2, 'Switch.Toggle {"id":0}', 'Cover.GoToPosition {"id":0,"pos":20}'],
] as const)('an action on a Gen%d device', (generation, toggle, position) => {
  it('is done once, with the stored password', async () => {
    await setup(generation, 'secret');
    await expect(execute('switch:0', 'toggle')).resolves.toMatchObject({ outcome: 'confirmed' });
    await expect(execute('cover:0', 'position', { position: 20 })).resolves.toMatchObject({ outcome: 'confirmed' });
    expect(fake.actions).toEqual([toggle, position]);
  });

  it('is unconfirmed and never repeated when the answer gets lost', async () => {
    await setup(generation);
    jest.spyOn(rig.sessions, 'use').mockImplementation(function (device, credentials, work) {
      return (Object.getPrototypeOf(rig.sessions) as typeof rig.sessions).use.call(
        rig.sessions,
        device,
        credentials,
        work as never,
        150,
      ) as never;
    });
    fake.swallowsAnswers = true;
    await expect(execute('switch:0', 'toggle')).resolves.toMatchObject({ outcome: 'unconfirmed' });
    expect(fake.actions).toEqual([toggle]);
  });

  it('is rejected when the device says no', async () => {
    await setup(generation);
    fake.refuses = generation === 1 ? 400 : -109;
    const { outcome, reason } = await execute('cover:0', 'position', { position: 20 });
    expect(outcome).toBe('rejected');
    expect(reason).toMatch(generation === 1 ? /HTTP 400/ : /cannot do this now.*-109/);
  });

  it('is rejected with a reason when the password is wrong, and refused from then on', async () => {
    await setup(generation, 'secret');
    fake.password = 'changed';
    const rejected = await execute('switch:0', 'on');
    expect(rejected).toMatchObject({ outcome: 'rejected', reason: expect.stringContaining('admin password') });
    await expect(execute('switch:0', 'on')).resolves.toMatchObject({ outcome: 'refused' });
    expect(fake.actions).toEqual([]);
  });

  it('is unreachable without the device', async () => {
    await setup(generation);
    rig.cutOff();
    await expect(execute('switch:0', 'on')).resolves.toMatchObject({ outcome: 'unreachable' });
  });

  it('never goes to another device at the address, nor does the password', async () => {
    await setup(generation, 'secret');
    const deviceId = fake.mac;
    fake.mac = '112233445566';
    const { outcome, reason } = await rig.actions.execute({
      deviceId,
      part: 'switch:0',
      action: 'on',
      arguments: {},
    } as never);
    expect(outcome).toBe('unreachable');
    expect(reason).toContain('Another Shelly');
    expect(fake.actions).toEqual([]);
    expect(fake.frames.every(({ auth }) => auth === undefined)).toBe(true);
  });
});

it('does not try a device whose address is not known any more', async () => {
  await setup(2);
  const stranger = await FakeShelly.start(2);
  stranger.mac = '112233445566';
  try {
    await rig.add(stranger, { contact: false });
    await expect(execute('switch:0', 'on')).resolves.toMatchObject({ outcome: 'unreachable' });
  } finally {
    await stranger.stop();
  }
});

it('is rejected when a Gen1 relay answers that it is still off', async () => {
  await setup(1);
  jest
    .spyOn(rig.http, 'getJson')
    .mockImplementation(async (url) => (url.endsWith('/shelly') ? { mac: fake.mac } : { ison: false }));
  await expect(execute('switch:0', 'on')).resolves.toMatchObject({ outcome: 'rejected' });
  await expect(execute('switch:0', 'off')).resolves.toMatchObject({ outcome: 'confirmed' });
});

it('tells what went out from what did not', () => {
  const notSent = new ShellyNetworkError('refused', { sent: false });
  expect(failedAction(notSent, true).outcome).toBe('unreachable');
  expect(failedAction(new ShellyNetworkError('timeout', { timedOut: true }), true).outcome).toBe('unconfirmed');
  expect(failedAction('odd', true)).toEqual({ outcome: 'unconfirmed', reason: 'odd' });
  expect(problemOf(new Error('odd'))).toEqual({ state: 'unreachable', reason: 'device_unreachable' });
});
