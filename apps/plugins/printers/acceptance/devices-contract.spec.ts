// What Attraccess relies on in every provider, for a printer.
import { runDeviceProviderContract } from '../../../../libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases';
import { PrinterRig } from '../backend/testing/rig.test-utils';

runDeviceProviderContract('a printer', async () => {
  const rig = await new PrinterRig().start();
  const { id, device } = await rig.addPrinter();
  device.printing('part.gcode');
  await rig.settle(id);
  return {
    provider: rig.provider,
    deviceId: String(id),
    unknownDeviceId: '999999',
    report: () => device.report({ progress: 40 }),
    disconnect: () => device.cutOff(),
    reconnect: () => device.report({ online: true }),
    stop: () => rig.stop(),
  };
});
