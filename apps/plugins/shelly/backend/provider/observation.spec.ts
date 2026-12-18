import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { FakeShelly, until } from '../testing/fake-shelly.test-utils';
import { ADDRESS, ShellyRig } from '../testing/shelly-rig.test-utils';

let fake: FakeShelly;
let rig: ShellyRig;
/** What the observer was told: one line per call. */
let said: string[];

const observer: DeviceObserver = {
  snapshot: (device, readings) =>
    said.push(`snapshot ${device.name} ${readings.map(({ state, reading }) => `${state}=${reading.value}`).join()}`),
  settled: () => said.push('settled'),
  readings: (readings, { live }) =>
    said.push(
      `${live ? 'live' : 'not live'} ${readings.map(({ state, reading }) => `${state}=${reading.value}`).join()}`,
    ),
  health: ({ state, reason }) => said.push(`health ${state} ${reason}`),
  event: ({ part, event, data }) => said.push(`event ${part} ${event} ${String(data.reported)}`),
  device: (device) =>
    said.push(device ? `device ${device.name} ${device.parts.map(({ key }) => key).join()}` : 'device gone'),
  interrupted: (reason) => said.push(`interrupted ${reason}`),
};
const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const says = (line: string) => until(() => said.includes(line), `"${line}" in ${JSON.stringify(said)}`);

async function setup(generation: number, status: Record<string, unknown>, options = {}) {
  said = [];
  fake = await FakeShelly.start(generation);
  fake.status = status;
  rig = new ShellyRig();
  return rig.add(fake, options);
}
const observe = () => rig.provider.observe(fake.mac, observer);

afterEach(async () => {
  rig.stop();
  await fake.stop();
});

it('tells changes as they happen, and only what changed', async () => {
  await setup(2, { 'switch:0': { output: false, apower: 0 }, 'input:0': { state: null } });
  observe();
  await says('snapshot Saw on=false,power=0');
  fake.notify({ 'switch:0': { output: true } });
  fake.notify({ 'switch:0': { output: true, apower: 7 } });
  fake.push('input:0', 'long_push');
  await says('event input:0 long long_push');
  await settle();
  expect(said).toEqual([
    'snapshot Saw on=false,power=0',
    'live on=true',
    'live power=7',
    'event input:0 long long_push',
  ]);
});

it('tells the pushes a Gen1 device counted, but none from before', async () => {
  const pushes = (event_cnt: number) => ({ inputs: [{ input: 0, event: 'S', event_cnt }] });
  await setup(1, pushes(7));
  observe();
  await says('snapshot Saw on=false');
  await settle(30);
  fake.status = pushes(8);
  await says('event input:0 short S');
  rig.cutOff();
  await says('interrupted device_unreachable');
  fake.status = pushes(9);
  rig.network[ADDRESS] = fake;
  await until(() => said.filter((line) => line.startsWith('snapshot')).length === 2, 'the new baseline');
  await settle(30);
  expect(said.filter((line) => line.startsWith('event'))).toHaveLength(1);
});

it('tells new parts first, and their values not as a change', async () => {
  await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  fake.notify({ 'switch:1': { output: true } });
  await says('not live on=true');
  expect(said[1]).toBe('device Saw switch:0,switch:1');
  await until(
    async () => (await rig.registry.findByHardwareId(fake.mac))?.components.length === 2,
    'the parts to be stored',
  );
});

it('says once why a device is not heard, with the parts it had', async () => {
  await setup(2, { 'switch:0': { output: false } });
  rig.cutOff();
  observe();
  await says('interrupted device_unreachable');
  await settle();
  expect(said).toEqual([
    'device Saw switch:0',
    'health unreachable device_unreachable',
    'interrupted device_unreachable',
  ]);
  rig.network[ADDRESS] = fake;
  await says('snapshot Saw on=false');
});

it('tells a health that another contact found out first', async () => {
  await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  rig.health.set(fake.mac, 'unreachable', 'device_unreachable');
  rig.cutOff();
  await says('health unreachable device_unreachable');
  await settle();
  expect(said.filter((line) => line.startsWith('health'))).toHaveLength(1);
});

it('does not ask again after a wrong password, and starts over with a new one', async () => {
  const { id } = await setup(2, { 'switch:0': { output: false } });
  await rig.registry.saveAdminPassword(id, { encrypted: 'enc(old)', username: 'admin' });
  fake.password = 'new';
  observe();
  await says('interrupted password_rejected');
  await settle();
  const frames = fake.frames.length;
  await settle();
  expect(fake.frames).toHaveLength(frames);
  const device = await rig.provider.describe(fake.mac);
  expect(device?.health).toMatchObject({ state: 'faulted', reason: 'password_rejected' });
  expect(device?.attention).toEqual([
    expect.objectContaining({
      key: 'password_rejected',
      link: expect.stringMatching(/^\/devices\/shelly\/[0-9A-F]+\/settings$/),
    }),
  ]);

  await rig.registry.saveAdminPassword(id, { encrypted: 'enc(new)', username: 'admin' });
  await says('snapshot Saw on=false');
  expect((await rig.provider.describe(fake.mac))?.attention).toEqual([]);
});

it('follows the device to its new address', async () => {
  await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  rig.cutOff();
  await says('interrupted device_unreachable');
  await rig.add(fake, { ipAddress: '192.0.2.8', contact: false });
  await until(() => said.filter((line) => line.startsWith('snapshot')).length === 2, 'the device at its new address');
});

it('tells a new name without a new connection', async () => {
  const { id } = await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  const connections = fake.connections;
  await rig.storage.storage
    .open((await import('../devices/registry/storage')).shellyStorage)
    .devices.update({ id }, { name: 'Mill' });
  await rig.registry.saveComponents(id, []);
  await says('device Mill switch:0');
  expect(fake.connections).toBe(connections);
});

it('ends with the device, and starts over when it is added again', async () => {
  const { id } = await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  await rig.registry.delete(id);
  await says('device gone');
  await until(() => fake.openConnections === 0, 'the connection to end');
  await rig.add(fake, { name: 'Again', contact: false });
  await says('snapshot Again on=false');
});

it('goes on when the record cannot be read for once', async () => {
  const { id } = await setup(2, { 'switch:0': { output: false } });
  observe();
  await says('snapshot Saw on=false');
  jest.spyOn(rig.registry, 'findByHardwareId').mockRejectedValueOnce(new Error('database gone'));
  await rig.registry.updateAuthState(id, 'none');
  await until(() => rig.warn.mock.calls.length, 'the warning');
  fake.notify({ 'switch:0': { output: true } });
  await says('live on=true');
});

it('has no connection of its own unless somebody observes', async () => {
  await setup(2, { 'switch:0': { output: false } });
  await until(() => fake.openConnections === 0, 'the first contact to end');
  const connections = fake.connections;
  const observation = observe();
  await says('snapshot Saw on=false');
  observation.release();
  await until(() => fake.openConnections === 0, 'the connection to end');
  await settle();
  expect(fake.connections).toBe(connections + 1);
});
