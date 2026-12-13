// What the device nodes promise, with a WAGO controller: the real device services of the API over this plugin's
// provider, and a controller behind a fake broker.
import { runDeviceSemantics } from '../../../../api/src/devices/testing/device-semantics.test-cases';
import { createWagoRig } from '../../backend/devices/testing/wago-rig.test-fixture';

runDeviceSemantics('a WAGO controller', async () => {
  const rig = await createWagoRig({ channels: [{ id: 'power', capabilities: ['measurement'] }] });
  await rig.start();
  const report = async (value: number) => {
    await rig.controller.state();
    await rig.controller.measure('power', value * 1_000);
  };
  return {
    provider: rig.provider,
    deviceId: '1',
    number: { part: 'power', state: 'measurement' },
    report,
    disconnect: () => rig.controller.lastWill(),
    reconnect: (value) => {
      rig.controller.connection += 1;
      return report(value);
    },
    remove: async () => void (await rig.wago.remove(1)),
    stop: () => rig.stop(),
  };
});
