import { FakeShelly } from '../testing/fake-shelly.test-utils';
import { ShellyRig } from '../testing/shelly-rig.test-utils';
import { linkOf, zigbeeAddressOf } from './link';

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
  });

  it('says that a device does not answer over Wi-Fi', async () => {
    const id = await add();
    rig.cutOff();
    expect(await rig.zigbeeController.state(id)).toMatchObject({ reachable: false, radio: true, link: null });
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
    await rig.zigbeeController.link(id, { deviceId: ZIGBEE_ID });
    await expect(rig.zigbeeController.link(second.mac, { deviceId: ZIGBEE_ID })).rejects.toThrow('already linked');
    await second.stop();
  });
});
