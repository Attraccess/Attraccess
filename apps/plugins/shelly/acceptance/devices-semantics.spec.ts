// What the device nodes promise, with Shellys: the real device services of the API over this plugin's provider.
import { runDeviceSemantics } from '../../../api/src/devices/testing/device-semantics.test-cases';
import { FakeShelly } from '../backend/testing/fake-shelly.test-utils';
import { ADDRESS, ShellyRig } from '../backend/testing/shelly-rig.test-utils';

type Status = Record<string, unknown>;

interface Example {
  name: string;
  generation: number;
  number: { part: string; state: string };
  status(value: number): Status;
}

const EXAMPLES: readonly Example[] = [
  {
    name: 'a Gen1 relay that is polled',
    generation: 1,
    number: { part: 'switch:0', state: 'power' },
    status: (power) => ({ relays: [{ ison: true }], meters: [{ power, is_valid: true }] }),
  },
  {
    name: 'a later plug that reports changes',
    generation: 2,
    number: { part: 'switch:0', state: 'power' },
    status: (apower) => ({ 'switch:0': { output: true, apower } }),
  },
];

for (const { name, generation, number, status } of EXAMPLES) {
  runDeviceSemantics(name, async () => {
    const fake = await FakeShelly.start(generation);
    fake.status = status(0);
    const rig = new ShellyRig();
    const { id } = await rig.add(fake);
    return {
      provider: rig.provider,
      deviceId: fake.mac,
      number,
      report: (value) => {
        if (generation === 1) fake.status = status(value);
        else fake.notify(status(value));
      },
      disconnect: () => void rig.cutOff(),
      reconnect: (value) => {
        fake.status = status(value);
        rig.network[ADDRESS] = fake;
      },
      remove: () => rig.registry.delete(id),
      stop: async () => {
        rig.stop();
        await fake.stop();
      },
    };
  });
}
