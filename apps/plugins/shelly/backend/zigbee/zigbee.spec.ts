import { FakeShelly } from '../testing/fake-shelly.test-utils';
import { ShellyRig } from '../testing/shelly-rig.test-utils';
import { linkOf, storedZigbeeLink, zigbeeAddressOf } from './link';

const ZIGBEE_ID = '0xa8032afffebe5434';

describe('Shelly and Zigbee', () => {
  let rig: ShellyRig;
  let fake: FakeShelly;

  beforeEach(async () => {
    rig = new ShellyRig();
    fake = await FakeShelly.start(4);
    fake.zigbee = { enable: false, network: 'disabled' };
    fake.status = { 'switch:0': { id: 0, output: false } };
  });

  afterEach(async () => {
    rig.stop();
    await fake.stop();
  });

  const add = async () => {
    await rig.add(fake);
    return fake.mac;
  };

  it('derives the address from the MAC address', () => {
    expect(zigbeeAddressOf('A8032ABE5434')).toBe(ZIGBEE_ID);
  });

  it('accepts only a Zigbee address and a map of part keys as a link', () => {
    expect(linkOf({ deviceId: ZIGBEE_ID })).toEqual({ deviceId: ZIGBEE_ID, parts: {} });
    expect(linkOf({ deviceId: 'plug' })).toBeNull();
    expect(linkOf({ deviceId: ZIGBEE_ID, parts: { 'switch:0': 1 } })).toBeNull();
    expect(storedZigbeeLink(ZIGBEE_ID, 'not JSON')).toBeNull();
  });

  it('learns at a contact whether there is a radio, which decides whether the device page offers Zigbee', async () => {
    const id = await add();
    expect((await rig.provider.describe(id))?.features).toEqual(['zigbee-radio']);
  });

  it('knows a device without a radio', async () => {
    fake.zigbee = null;
    const id = await add();
    expect((await rig.provider.describe(id))?.features).toEqual([]);
    expect(await rig.zigbeeController.state(id)).toMatchObject({ reachable: true, radio: false, enabled: false });
  });

  it('switches Zigbee on, restarts the device and lets it look for a network', async () => {
    const id = await add();
    await expect(rig.zigbeeController.enable(id)).resolves.toEqual({ restarted: true });
    await rig.zigbeeController.steer(id);
    expect(fake.rpcCalls).toEqual(
      expect.arrayContaining(['Zigbee.SetConfig {"config":{"enable":true}}', 'Shelly.Reboot {}']),
    );
    expect(await rig.zigbeeController.state(id)).toMatchObject({ enabled: true, networkState: 'steering' });
    await rig.zigbeeController.disable(id);
    expect(await rig.zigbeeController.state(id)).toMatchObject({ enabled: false, networkState: null });
  });

  it('says why a step failed', async () => {
    const id = await add();
    fake.refuses = 500;
    await expect(rig.zigbeeController.enable(id)).rejects.toThrow('HTTP 500');
    const failure = await rig.zigbeeController.enable(id).catch((error) => error.getResponse());
    expect(failure.text).toEqual({ en: 'The Shelly refused this. Try again.', de: expect.stringContaining('Shelly') });
  });

  it('says that a device does not answer over Wi-Fi', async () => {
    const id = await add();
    rig.cutOff();
    expect(await rig.zigbeeController.state(id)).toMatchObject({
      reachable: false,
      problem: 'unreachable',
      radio: true,
      link: null,
    });
  });

  it('says that the password is missing instead of that the device does not answer', async () => {
    fake.password = 'secret';
    const { hardwareId } = await rig.add(fake);
    expect(await rig.zigbeeController.state(hardwareId as string)).toMatchObject({
      reachable: false,
      problem: 'password',
    });
  });

  it('neither changes nor judges another Shelly that got the address', async () => {
    const id = await add();
    fake.mac = 'A8032ABE0000';
    fake.zigbee = null;
    expect(await rig.zigbeeController.state(id)).toMatchObject({ reachable: false, problem: 'other_device' });
    fake.zigbee = { enable: false, network: 'disabled' };
    fake.rpcCalls.length = 0;
    for (const step of ['enable', 'steer', 'disable'] as const) {
      await expect(rig.zigbeeController[step](id)).rejects.toThrow('Another Shelly');
    }
    expect(fake.rpcCalls).toEqual([]);
    expect((await rig.registry.findByHardwareId(id))?.zigbeeRadio).toBe(true);
  });

  it('asks a device without a radio again once its firmware changed', async () => {
    fake.zigbee = null;
    const id = await add();
    const contact = async () => {
      await rig.contacts.contact((await rig.registry.findByHardwareId(id)) as never);
      return (await rig.registry.findByHardwareId(id))?.zigbeeRadio;
    };
    fake.zigbee = { enable: false, network: 'disabled' };
    expect(await contact()).toBe(false);
    fake.firmware = '1.8.0';
    expect(await contact()).toBe(true);
  });

  it('is replaced by the Zigbee device while it is linked, and keeps the link over a probe', async () => {
    const id = await add();
    await rig.zigbeeController.link(id, { deviceId: ZIGBEE_ID, parts: { 'switch:0': 'main' } });
    const [device] = await rig.registry.listIdentified();
    await rig.contacts.contact(device);
    expect((await rig.provider.describe(id))?.replacedBy).toEqual({
      provider: 'zigbee2mqtt',
      deviceId: ZIGBEE_ID,
      parts: { 'switch:0': 'main' },
    });
    await rig.zigbeeController.unlink(id);
    expect((await rig.provider.describe(id))?.replacedBy).toBeUndefined();
  });

  it('links a Zigbee device to one Shelly only', async () => {
    const id = await add();
    const second = await FakeShelly.start(4);
    second.mac = 'A8032ABE0000';
    await rig.add(second, { ipAddress: '192.0.2.8', name: 'Lathe' });
    const links = await Promise.allSettled(
      [id, second.mac].map((shelly) => rig.zigbeeController.link(shelly, { deviceId: ZIGBEE_ID })),
    );
    expect(links.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect((links[1] as PromiseRejectedResult).reason.message).toContain('already linked');
    // The same link again is no conflict.
    await rig.zigbeeController.link(id, { deviceId: ZIGBEE_ID });
    await second.stop();
  });
});
