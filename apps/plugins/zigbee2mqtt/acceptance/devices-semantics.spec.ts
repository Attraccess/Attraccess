// What the device nodes promise, with Zigbee devices: the real device services of the API over this plugin's provider.
import { runDeviceSemantics } from '../../../api/src/devices/testing/device-semantics.test-cases';
import { EXPOSES, fakeDevice } from '../backend/testing/devices.fixture';
import { Zigbee2MqttRig } from '../backend/testing/rig.test-utils';

const PLUG = '0x00158d0001111111';

runDeviceSemantics('a plug with metering', async () => {
  const rig = new Zigbee2MqttRig();
  rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
  await rig.start();
  return {
    provider: rig.provider,
    deviceId: PLUG,
    number: { part: 'main', state: 'power' },
    report: (power) => rig.z2m.report('Saw plug', { state: 'ON', power }),
    disconnect: () => rig.z2m.offline(),
    reconnect: (power) => {
      rig.z2m.send('bridge/state', { state: 'online' }, true);
      rig.z2m.report('Saw plug', { state: 'ON', power });
    },
    remove: async () => {
      rig.z2m.devices = [];
      rig.z2m.list();
    },
    stop: () => rig.stop(),
  };
});
