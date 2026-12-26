// What Attraccess relies on in every provider, for a plug, a light, a button and a group.
import { runDeviceProviderContract } from '../../../../libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases';
import { EXPOSES, fakeDevice } from '../backend/testing/devices.fixture';
import { COORDINATOR } from '../backend/testing/fake-z2m.test-utils';
import { Zigbee2MqttRig } from '../backend/testing/rig.test-utils';

const PLUG = '0x00158d0001111111';

const DEVICES = [
  ['a plug with metering', PLUG, EXPOSES.plug],
  ['a color light', PLUG, EXPOSES.colorLight],
  ['a button', PLUG, EXPOSES.button],
  ['a group', `group-${COORDINATOR}-1`, EXPOSES.plug],
] as const;

for (const [name, deviceId, exposes] of DEVICES) {
  runDeviceProviderContract(name, async () => {
    const rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', exposes)];
    rig.z2m.groups = [{ id: 1, friendly_name: 'Saws', members: [{ ieee_address: PLUG, endpoint: 1 }] }];
    await rig.start();
    return {
      provider: rig.provider,
      deviceId,
      unknownDeviceId: '0x00158d0009999999',
      report: () => rig.z2m.report('Saw plug', { state: 'ON', action: 'single' }),
      disconnect: () => rig.broker.lose(1),
      reconnect: () => rig.broker.restore(1),
      stop: () => rig.stop(),
    };
  });
}
