import { FakeShelly, until } from '../testing/fake-shelly.test-utils';
import { ADDRESS, ShellyRig } from '../testing/shelly-rig.test-utils';

let fake: FakeShelly;
let rig: ShellyRig;

beforeEach(async () => {
  fake = await FakeShelly.start(2);
  fake.status = { 'switch:0': { output: true, apower: 12, aenergy: { total: 1500 } }, 'cover:1': { state: 'open' } };
  rig = new ShellyRig();
});
afterEach(async () => {
  rig.stop();
  await fake.stop();
  jest.useRealTimers();
});

const PROBED = {
  generation: null,
  model: null,
  authState: 'unknown' as const,
  lastProbeAt: null,
  lastProbeError: null,
};
const read = (state: string, part = 'switch:0', timeoutMs = 2000) =>
  rig.provider.read({ deviceId: fake.mac, part, state, timeoutMs });

it('hands over the whole logo its devices name, and nothing else', async () => {
  await rig.add(fake);
  const [{ picture }] = await rig.provider.list();
  const ask = (kind: 'product' | 'logo', key: string) =>
    rig.provider.picture({ kind, key, signal: new AbortController().signal });
  const logo = Buffer.from((await ask('logo', picture?.logo ?? '')) ?? []);
  expect(logo.subarray(1, 4).toString()).toBe('PNG');
  expect(logo.subarray(-8, -4).toString()).toBe('IEND');
  expect([await ask('product', 'shelly'), await ask('logo', 'other')]).toEqual([null, null]);
});

describe('the list', () => {
  it('names a device by its hardware ID and describes what it has, also while it is offline', async () => {
    await rig.add(fake);
    rig.cutOff();
    const [device] = await rig.provider.list();
    expect(device).toMatchObject({
      id: 'A8032ABE5434',
      name: 'Saw',
      removable: true,
      health: { state: 'reachable' },
      parts: [
        { key: 'switch:0', name: { en: 'Switch 0', de: 'Schalter 0' } },
        { key: 'cover:1', name: { en: 'Cover 1', de: 'Rollladen 1' } },
      ],
    });
    const energy = device.parts[0].states.find(({ key }) => key === 'energy');
    expect(energy).toMatchObject({ unit: 'kWh', cumulative: true, readable: true });
  });

  it('says what stays after an output or a light was set, never for a toggle or a cover', async () => {
    fake.status = { 'light:0': { output: true, brightness: 40 }, 'cover:0': { state: 'open', pos_control: true } };
    await rig.add(fake);
    const actions = (await rig.provider.list())[0].parts.flatMap((part) => part.actions);
    expect(actions.map(({ key }) => key)).toEqual(expect.arrayContaining(['toggle', 'open', 'close', 'position']));
    expect(actions.flatMap(({ key, sets }) => (sets ? [[key, sets]] : []))).toEqual([
      ['on', [{ state: 'on', value: true }]],
      ['off', [{ state: 'on', value: false }]],
      ['brightness', [{ state: 'brightness', argument: 'brightness' }]],
    ]);
  });

  it('asks devices whose last answer is old in the background, and tells when that changed something', async () => {
    rig.provider.onModuleInit();
    await rig.add(fake, { contact: false });
    expect((await rig.provider.list())[0]).toMatchObject({ parts: [], health: { state: 'unknown' } });
    await until(() => rig.health.of(fake.mac).state === 'reachable', 'the contact');
    expect(rig.registration.changed).toHaveBeenCalled();
    const requests = fake.httpRequests.length;
    expect((await rig.provider.list())[0].parts).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.httpRequests).toHaveLength(requests);
  });

  it('does not contact a device that is heard through an observation', async () => {
    const device = await rig.add(fake);
    const observer = { snapshot: jest.fn(), readings: jest.fn(), health: jest.fn(), settled: jest.fn() };
    const observation = rig.provider.observe(fake.mac, {
      ...observer,
      event: jest.fn(),
      device: jest.fn(),
      interrupted: jest.fn(),
    });
    await until(() => observer.snapshot.mock.calls.length > 0, 'the snapshot');
    const contact = jest.spyOn(rig.contacts, 'contact');
    // Any change of the record makes the last contact count as old.
    await rig.registry.saveComponents(device.id, []);
    const list = jest.spyOn(rig.registry, 'list');
    await rig.provider.list();
    await until(() => list.mock.calls.length > 0, 'the look at the registry');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(contact).not.toHaveBeenCalled();

    observation.release();
    await rig.provider.list();
    await until(() => contact.mock.calls.length > 0, 'the contact');
  });

  it('looks up only the device it talks to', async () => {
    const device = await rig.add(fake, { contact: false });
    const all = jest.spyOn(rig.registry, 'listIdentified');
    await rig.contacts.contact(device);
    expect(all).not.toHaveBeenCalled();
    expect(rig.health.of(fake.mac).state).toBe('reachable');
  });

  it('leaves a device out until it said who it is, which is found out by itself', async () => {
    const { id } = await rig.registry.create({ name: 'Old', ipAddress: ADDRESS, ...PROBED });
    expect(await rig.provider.list()).toEqual([]);
    rig.network[ADDRESS] = fake;
    rig.contacts.onApplicationBootstrap();
    await until(async () => (await rig.provider.list()).length === 1, 'the device');
    expect((await rig.registry.findByHardwareId(fake.mac))?.id).toBe(id);
  });

  it('asks again and again for the hardware ID of a device that was away', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    await rig.registry.create({ name: 'Old', ipAddress: ADDRESS, ...PROBED });
    const contact = jest.spyOn(rig.contacts, 'contact').mockResolvedValue();
    rig.contacts.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(contact).toHaveBeenCalledTimes(3);
    rig.contacts.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(contact).toHaveBeenCalledTimes(3);
  });
});

describe('a contact', () => {
  it('happens once however many ask', async () => {
    const device = await rig.add(fake, { contact: false });
    await Promise.all([rig.contacts.contact(device), rig.contacts.contact(device)]);
    expect(fake.httpRequests).toEqual(['/shelly']);
  });

  it('tells a protected device without a password, and asks again once there is one', async () => {
    fake.password = 'secret';
    const { id } = await rig.add(fake);
    expect(await rig.provider.describe(fake.mac)).toMatchObject({
      parts: [],
      health: { state: 'faulted', reason: 'password_missing' },
      attention: [{ key: 'password_missing', severity: 'warning', link: '/devices/shelly/A8032ABE5434/settings' }],
    });
    await rig.registry.saveAdminPassword(id, { encrypted: 'enc(secret)', username: 'admin' });
    await rig.contacts.refresh();
    expect((await rig.provider.describe(fake.mac))?.parts).toHaveLength(2);
  });

  it('says when another device answers at the address', async () => {
    const device = await rig.add(fake);
    const id = fake.mac;
    fake.mac = '112233445566';
    await rig.contacts.contact(device);
    expect((await rig.provider.describe(id))?.health).toMatchObject({ reason: 'other_device_at_address' });
    expect((await rig.registry.findById(device.id))?.lastProbeError).toContain('Another Shelly');
  });

  it('never fails because the registry does', async () => {
    jest.spyOn(rig.registry, 'list').mockRejectedValueOnce(new Error('database gone'));
    await expect(rig.contacts.refresh()).resolves.toBeUndefined();
    expect(rig.warn).toHaveBeenCalledWith(expect.stringContaining('database gone'));
  });
});

describe('a removal', () => {
  it('forgets the device, says it was removable and leaves others alone', async () => {
    const other = await FakeShelly.start(2);
    other.mac = 'B0B0B0B0B0B0';
    try {
      await rig.add(fake);
      await rig.add(other, { ipAddress: '192.0.2.8', name: 'Other' });
      const [first] = await rig.provider.list();
      expect(first.removable).toBe(true);

      await rig.provider.remove(fake.mac);

      expect(await rig.provider.describe(fake.mac)).toBeNull();
      expect((await rig.provider.list()).map(({ name }) => name)).toEqual(['Other']);
    } finally {
      await other.stop();
    }
  });

  it('is a no-op for a device that is gone already', async () => {
    await expect(rig.provider.remove('UNKNOWN')).resolves.toBeUndefined();
  });
});

describe('a read', () => {
  it('asks the device itself', async () => {
    await rig.add(fake);
    fake.status = { 'switch:0': { output: false, aenergy: { total: 1_002_845.678 } } };
    expect(await read('energy')).toMatchObject({
      available: true,
      value: 1002.845678,
      unit: 'kWh',
      freshness: 'fresh',
    });
    expect(await read('on')).toMatchObject({ available: true, value: false });
    expect(await read('power')).toMatchObject({ available: false, value: null, reason: 'not_reported' });
    expect(await read('on', 'switch:7')).toMatchObject({ available: false, reason: 'not_reported' });
  });

  it('gives a reason and never 0 when the device cannot say', async () => {
    const { id } = await rig.add(fake);
    fake.silent = true;
    expect(await read('energy', 'switch:0', 100)).toMatchObject({ available: false, value: null, reason: 'timeout' });
    fake.silent = false;
    rig.cutOff();
    expect(await read('energy')).toMatchObject({ value: null, reason: 'device_unreachable' });
    await rig.registry.updateAuthState(id, 'required');
    expect(await read('energy')).toMatchObject({ value: null, reason: 'password_missing' });
    await rig.registry.delete(id);
    expect(await read('energy')).toMatchObject({ available: false });
    expect(await rig.provider.describe(fake.mac)).toBeNull();
  });
});
