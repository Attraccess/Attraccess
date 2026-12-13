// A known Shelly follows its hardware ID to a new address, but only once it is gone from the old one.
import { FakeShelly } from '../../testing/fake-shelly.test-utils';
import { ShellyRig } from '../../testing/shelly-rig.test-utils';
import type { ShellyDevice } from '../registry/storage';
import { ShellyController } from '../controller';
import { DiscoveryService } from './service';

jest.mock('./mdns', () => ({ discoverViaMdns: jest.fn().mockResolvedValue([]) }));

const OLD = '10.0.3.1';
const NEW = '10.0.3.2';
const PASSWORD = { encrypted: 'enc(secret)', username: 'admin' };

let saw: FakeShelly;
let claimant: FakeShelly;
let rig: ShellyRig;
let id: number;

beforeEach(async () => {
  saw = await FakeShelly.start(2);
  claimant = await FakeShelly.start(2);
  saw.password = 'secret';
  rig = new ShellyRig();
  ({ id } = await rig.add(saw, { ipAddress: OLD, contact: false }));
  await rig.registry.saveAdminPassword(id, PASSWORD);
});
afterEach(async () => {
  rig.stop();
  await Promise.all([saw.stop(), claimant.stop()]);
});

const search = () => new DiscoveryService(rig.registry, rig.probe, rig.claims).discover('10.0.3.0/30');
/** From now on only these devices answer. */
const answerAt = (network: Record<string, FakeShelly>) => {
  for (const address of Object.keys(rig.network)) delete rig.network[address];
  Object.assign(rig.network, network);
};
const recordOf = async (wanted: number) => (await rig.registry.findById(wanted)) as ShellyDevice;
const record = () => recordOf(id);

describe('a search', () => {
  it('leaves a device at its address while it answers there, whoever else names its hardware ID', async () => {
    rig.network[NEW] = claimant;
    const { devices } = await search();
    expect(devices.map(({ deviceId, ipAddress }) => [deviceId, ipAddress])).toEqual([[id, OLD]]);
    expect(await record()).toMatchObject({
      ipAddress: OLD,
      authState: 'required',
      lastProbeError: expect.stringContaining(`The device at ${NEW} says it is "Saw" (${saw.mac})`),
    });
    expect(await rig.registry.findAdminPassword(id)).toEqual(PASSWORD);
    expect(rig.warn).toHaveBeenCalledTimes(1);
    // The next contact with the device itself takes the notice away.
    await rig.contacts.contact(await record());
    expect(await record()).toMatchObject({ lastProbeError: null });
  });

  it('asks the old address also when it is outside the searched network', async () => {
    const outside = '10.0.9.9';
    await rig.registry.register({
      name: 'x',
      ipAddress: outside,
      hardwareId: saw.mac,
      generation: 2,
      model: 'FAKE',
      authState: 'required',
      lastProbeAt: null,
      lastProbeError: null,
    });
    answerAt({ [outside]: saw, [NEW]: claimant });
    expect((await search()).devices).toEqual([]);
    expect(await record()).toMatchObject({ ipAddress: outside });
  });

  it('follows a device that is gone from its old address, with its password', async () => {
    answerAt({ [NEW]: saw });
    expect((await search()).devices).toEqual([expect.objectContaining({ deviceId: id, ipAddress: NEW, isNew: false })]);
    expect(await record()).toMatchObject({ ipAddress: NEW, adminPasswordState: 'stored', lastProbeError: null });
    expect(rig.warn).not.toHaveBeenCalled();
  });

  it('follows devices that swapped their addresses', async () => {
    claimant.mac = '112233445566';
    const { id: other } = await rig.add(claimant, { ipAddress: NEW, name: 'Lathe', contact: false });
    answerAt({ [NEW]: saw, [OLD]: claimant });
    await search();
    expect(await record()).toMatchObject({ ipAddress: NEW, adminPasswordState: 'stored' });
    expect(await rig.registry.findById(other)).toMatchObject({ ipAddress: OLD });
  });

  it('never clears the password for a device that says at a new address that it has none', async () => {
    answerAt({ [NEW]: claimant });
    await search();
    expect(await record()).toMatchObject({ ipAddress: NEW, authState: 'none' });
    expect(await rig.registry.findAdminPassword(id)).toEqual(PASSWORD);
  });

  it('does not believe a device of another generation, also when the known one is away', async () => {
    const gen1 = await FakeShelly.start(1);
    answerAt({ [NEW]: gen1 });
    expect((await search()).devices).toEqual([]);
    expect(await record()).toMatchObject({ ipAddress: OLD, generation: 2, adminPasswordState: 'stored' });
    await gen1.stop();
  });

  it('adds a new device that answers at two addresses once, at the first', async () => {
    await rig.registry.delete(id);
    rig.network[NEW] = claimant;
    const { devices } = await search();
    expect(devices).toEqual([expect.objectContaining({ ipAddress: OLD, isNew: true })]);
    expect(await rig.registry.list()).toEqual([expect.objectContaining({ ipAddress: OLD })]);
  });
});

/** A record of the new address that says nothing about the device there. */
const addOld = () =>
  rig.registry.create({
    name: 'Old',
    ipAddress: NEW,
    generation: null,
    model: null,
    authState: 'unknown',
    lastProbeAt: null,
    lastProbeError: null,
  });

describe('an administrator', () => {
  const controller = () =>
    new ShellyController(
      rig.registry,
      rig.probe,
      {} as never,
      rig.deviceApi,
      {} as never,
      rig.credentials,
      {} as never,
      rig.claims,
    );

  it('cannot merge the records by asking one of them while the known device answers at its address', async () => {
    const old = await addOld();
    rig.network[NEW] = claimant;
    const asked = [
      () => controller().reprobe(old.id),
      () => controller().info(old.id),
      () => controller().setAuth(old.id, { password: 'new' }),
      () => controller().storeCredentials(old.id, { password: 'secret' }),
    ];
    for (const ask of asked) await expect(ask()).rejects.toMatchObject({ status: 409 });
    expect(await record()).toMatchObject({ ipAddress: OLD });
    expect(await rig.registry.findAdminPassword(id)).toEqual(PASSWORD);
    expect((await recordOf(old.id)).lastProbeError).toContain('add it by hand with its new address');
    expect(claimant.password).toBeNull();
  });

  it('moves a device by adding it at its new address, also when a record nobody identified holds that', async () => {
    const old = await addOld();
    rig.network[NEW] = claimant;
    const moved = await controller().add({ ipAddress: NEW });
    expect(moved).toMatchObject({ id, ipAddress: NEW });
    expect(await rig.registry.findById(old.id)).toBeNull();
  });

  it('cannot add a new device at the address of a record', async () => {
    await addOld();
    claimant.mac = '112233445566';
    rig.network[NEW] = claimant;
    await expect(controller().add({ ipAddress: NEW })).rejects.toMatchObject({ status: 409 });
  });
});

describe('a contact in the background', () => {
  it('keeps two records apart while the known device answers at its address, and says so once', async () => {
    const old = await addOld();
    rig.network[NEW] = claimant;
    await rig.contacts.contact(old);
    await rig.contacts.contact(await recordOf(old.id));
    expect(await record()).toMatchObject({ ipAddress: OLD, adminPasswordState: 'stored' });
    expect(await rig.registry.findById(old.id)).toMatchObject({
      hardwareId: null,
      lastProbeError: expect.stringContaining('says it is "Saw"'),
    });
    expect(rig.warn).toHaveBeenCalledTimes(1);
  });

  it('merges them once the known device is gone from its address', async () => {
    const old = await addOld();
    answerAt({ [NEW]: saw });
    await rig.contacts.contact(old);
    expect(await rig.registry.list()).toEqual([
      expect.objectContaining({ id, name: 'Saw', ipAddress: NEW, adminPasswordState: 'stored' }),
    ]);
  });

  it('says of a known device only that another one answers at its address', async () => {
    const lathe = await FakeShelly.start(2);
    lathe.mac = '112233445566';
    const { id: other } = await rig.add(lathe, { ipAddress: NEW, name: 'Lathe', contact: false });
    rig.network[NEW] = claimant;
    await rig.contacts.contact(await recordOf(other));
    expect((await rig.registry.findById(other))?.lastProbeError).toContain('Another Shelly answers');
    expect(await record()).toMatchObject({ ipAddress: OLD });
    await lathe.stop();
  });
});
