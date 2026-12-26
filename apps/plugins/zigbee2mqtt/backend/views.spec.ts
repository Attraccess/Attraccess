import { COORDINATOR } from './testing/fake-z2m.test-utils';
import { EXPOSES, fakeDevice } from './testing/devices.fixture';
import { until, Zigbee2MqttRig } from './testing/rig.test-utils';
import { bridgeView, deviceInfo } from './views';

const PLUG = '0x00158d0001111111';

describe("what the plugin's pages are told", () => {
  let rig: Zigbee2MqttRig;

  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug, { ota: true })];
    rig.z2m.groups = [{ id: 1, friendly_name: 'All', members: [{ ieee_address: PLUG, endpoint: 1 }] }];
    await rig.start();
  });
  afterEach(() => rig.stop());

  it('counts the devices and groups of a connection and names them as Attraccess does', () => {
    expect(bridgeView(rig.connection, 'Workshop')).toMatchObject({
      mqttServerName: 'Workshop',
      baseTopic: 'zigbee2mqtt',
      status: 'online',
      version: '2.14.4',
      deviceCount: 1,
      groupCount: 1,
      deviceIds: [PLUG, `group-${COORDINATOR}-1`],
      pairingOpen: false,
    });
  });

  it('describes a device, with when it was last heard and how well', async () => {
    const [device] = rig.connection.inventory?.devices ?? [];
    expect(deviceInfo(rig.connection, device)).toMatchObject({
      address: PLUG,
      manufacturer: 'Acme',
      model: 'M1',
      lastHeard: null,
      linkQuality: null,
      supportsFirmwareUpdates: true,
    });
    rig.z2m.report('Saw plug', { state: 'ON', last_seen: '2026-01-02T03:04:05.000Z' });
    await until(() => deviceInfo(rig.connection, device).linkQuality === 120);
    expect(deviceInfo(rig.connection, device).lastHeard).toBe('2026-01-02T03:04:05.000Z');
  });
});
