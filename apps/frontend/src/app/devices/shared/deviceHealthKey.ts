import { IPAD_REASONS } from '@attraccess/application-models';
import type { DeviceListItemDto, DeviceMissingReason } from '@attraccess/react-query-client';

export const DEVICE_HEALTH_KEYS = [
  'reachable',
  'sleeping',
  'appClosed',
  'stale',
  'unreachable',
  'faulted',
  'unknown',
  'missing',
] as const;

export type DeviceHealthKey = (typeof DEVICE_HEALTH_KEYS)[number];

/**
 * What the status of a device says: its health, or that it is gone while flows still use it. An iPad in use has its app
 * closed: neither asleep nor a fault.
 */
export const deviceHealthKey = ({
  health,
  missing,
}: Pick<DeviceListItemDto, 'health'> & { missing: `${DeviceMissingReason}` | null }): DeviceHealthKey => {
  if (missing === 'device_missing' || missing === 'provider_missing') return 'missing';
  return health.reason === IPAD_REASONS.appClosed ? 'appClosed' : health.state;
};
