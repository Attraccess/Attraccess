// What Attraccess relies on in every provider, for a Gen1 relay, a later plug, a cover and a button.
import { runDeviceProviderContract } from '../../../../libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases';
import { FakeShelly } from '../backend/testing/fake-shelly.test-utils';
import { ADDRESS, ShellyRig } from '../backend/testing/shelly-rig.test-utils';

const DEVICES: readonly (readonly [
  name: string,
  generation: number,
  model: string,
  status: Record<string, unknown>,
])[] = [
  [
    'a Gen1 relay',
    1,
    'SHSW-PM',
    {
      relays: [{ ison: true }],
      meters: [{ power: 12, total: 6000, is_valid: true }],
      inputs: [{ input: 0, event: 'S', event_cnt: 3 }],
      tmp: { tC: 41.5, tF: 106.7, is_valid: true },
    },
  ],
  [
    'a later plug',
    2,
    'SNPL-00112EU',
    { 'switch:0': { output: true, apower: 12, voltage: 230, current: 0.1, aenergy: { total: 100 } }, sys: {} },
  ],
  ['a cover', 2, 'SNSW-102P16EU', { 'cover:0': { state: 'stopped', pos_control: true, current_pos: 40 } }],
  ['a button', 3, 'S3SN-0U12A', { 'input:0': { id: 0, state: null } }],
];

for (const [name, generation, model, status] of DEVICES) {
  runDeviceProviderContract(name, async () => {
    const fake = await FakeShelly.start(generation);
    Object.assign(fake, { model, status });
    const rig = new ShellyRig();
    await rig.add(fake);
    return {
      provider: rig.provider,
      deviceId: fake.mac,
      unknownDeviceId: '112233445566',
      report: () => fake.push('input:0', 'single_push'),
      disconnect: () => void rig.cutOff(),
      reconnect: () => void (rig.network[ADDRESS] = fake),
      stop: async () => {
        rig.stop();
        await fake.stop();
      },
    };
  });
}
