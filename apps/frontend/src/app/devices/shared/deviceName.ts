import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { DeviceMissingReason } from '@attraccess/react-query-client';

interface NamedDevice {
  id: string;
  name: string;
  missing: `${DeviceMissingReason}` | null;
}

/** The name of a device for people. A missing device whose name nobody knows any more is only known by its ID. */
export function deviceName({ id, name, missing }: NamedDevice, tShared: TFunction): string {
  if (missing === null || name !== id) return name;
  return tShared(missing === 'device_missing' ? 'deletedDevice' : 'unknownDevice');
}
