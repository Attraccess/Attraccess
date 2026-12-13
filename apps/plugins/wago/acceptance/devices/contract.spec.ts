import { runDeviceProviderContract } from '../../../../../libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases';
import { createWagoRig } from '../../backend/devices/testing/wago-rig.test-fixture';

runDeviceProviderContract('a WAGO controller', async () => {
  const rig = await createWagoRig({
    channels: [
      { id: 'lamp', capabilities: ['output'] },
      { id: 'door', capabilities: ['input'] },
      { id: 'power', capabilities: ['measurement'] },
    ],
  });
  await rig.start();
  const report = async () => {
    await rig.controller.state({ outputs: { lamp: true }, inputs: { door: false } });
    await rig.controller.measure('power', 1_500);
  };
  await report();
  return {
    provider: rig.provider,
    deviceId: '1',
    unknownDeviceId: '99',
    report,
    disconnect: () => rig.controller.lastWill(),
    reconnect: async () => {
      rig.controller.connection += 1;
      await report();
    },
    stop: () => rig.stop(),
  };
});
