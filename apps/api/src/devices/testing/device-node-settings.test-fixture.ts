// Every setting the editor offers for a device node, for specs that must notice a new one.
import type { DeviceNodeKind } from '../flow/device-node-kind';
import { ARGUMENT_PREFIX, FILTER_PREFIX, type Config } from '../model/node-config';
import type { DeviceFlowRig } from './device-flow-rig.test-fixture';

const device = { provider: 'fake', deviceId: 'plug' };
const main = { ...device, part: 'main' };
const pressed = { ...device, part: 'input:0', event: 'pressed' };

/** Together these show every setting a kind has, as the editor only offers what fits the rest. */
export const DEVICE_NODE_CONFIGS: Record<DeviceNodeKind, Config[]> = {
  changed: [
    { ...main, state: 'power', startWhen: 'any' },
    { ...main, state: 'power', startWhen: 'above' },
    { ...main, state: 'on', startWhen: 'becomes' },
  ],
  event: [pressed],
  health: [
    { ...device, startWhen: 'any' },
    { ...device, startWhen: 'becomes' },
    { provider: 'mqtt', deviceId: 'x', startWhen: 'any' },
  ],
  read: [{ ...main, state: 'power' }],
  wait: [
    { ...main, waitFor: 'state', state: 'power' },
    { ...main, waitFor: 'state', state: 'on' },
    { ...pressed, waitFor: 'event' },
  ],
  control: [{ ...device, parts: ['main'], action: 'dim', arg_level: 50 }],
};

/** The keys of a node's settings, without what is only shown. The rig offers a `FakeDeviceProvider` as `fake`. */
export async function deviceNodeSettings(rig: DeviceFlowRig, kind: DeviceNodeKind, config: Config): Promise<string[]> {
  const { properties } = (await rig.schemas.schema(kind, config)) as {
    properties: Record<string, { readOnly?: boolean }>;
  };
  return Object.keys(properties).filter((key) => !properties[key].readOnly);
}

/** Arguments and filters have the keys of the device: `arg_<key>` stands for all of them. */
export function settingName(key: string): string {
  const prefix = [ARGUMENT_PREFIX, FILTER_PREFIX].find((candidate) => key.startsWith(candidate));
  return prefix ? `${prefix}<key>` : key;
}
