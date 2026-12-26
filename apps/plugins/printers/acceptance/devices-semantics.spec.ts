// What the device nodes promise, with a printer: the real device services of the API over this plugin's provider.
import { runDeviceSemantics } from '../../../api/src/devices/testing/device-semantics.test-cases';
import { reachable } from '../backend/testing/fake-brand.test-utils';
import { actor, PrinterRig } from '../backend/testing/rig.test-utils';

const temperatures = (nozzle: number) => ({
  temperatures: { nozzle, nozzleTarget: null, bed: null, bedTarget: null, chamber: null },
});

runDeviceSemantics('a printer', async () => {
  const rig = await new PrinterRig().start();
  const { id, device } = await rig.addPrinter();
  device.report(temperatures(0));
  return {
    provider: rig.provider,
    deviceId: String(id),
    number: { part: 'main', state: 'nozzle' },
    report: (value) => device.report(temperatures(value)),
    disconnect: () => device.cutOff(),
    reconnect: (value) => {
      device.snapshot = reachable(temperatures(value));
      device.report({});
    },
    remove: () => rig.admin.remove(actor(1), id),
    stop: () => rig.stop(),
  };
});
