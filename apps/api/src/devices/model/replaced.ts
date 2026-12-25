// A device that another one stands for, such as hardware that moved to another protocol. It stays usable by the flows
// that name it, but lists and pickers leave it out while the other one can be described.
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { deviceKeyOf } from '../directory/node-use';
import type { DeviceRef } from './node-config';

export type DescribedDevice = { device: DeviceRef; description: DeviceDescription };

export const replacementOf = ({ replacedBy }: DeviceDescription): DeviceRef | null =>
  replacedBy ? { provider: replacedBy.provider, deviceId: replacedBy.deviceId } : null;

/** The devices to leave out: replaced by one that is there and not itself replaced (two never hide each other). */
export function replacedKeys(devices: readonly DescribedDevice[]): Set<string> {
  const present = new Map(devices.map(({ device, description }) => [deviceKeyOf(device), description]));
  return new Set(
    devices.flatMap(({ device, description }) => {
      const by = replacementOf(description);
      const target = by && present.get(deviceKeyOf(by));
      return target && !target.replacedBy ? [deviceKeyOf(device)] : [];
    }),
  );
}
