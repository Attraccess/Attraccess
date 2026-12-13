import type { DeviceListItemDto } from '@attraccess/react-query-client';

export const DEVICE_HEALTH_KEYS = [
  'reachable',
  'sleeping',
  'stale',
  'unreachable',
  'faulted',
  'unknown',
  'missing',
] as const;

/** What the status column says about a device: its health, or that it is gone while flows still use it. */
export const deviceHealthKey = ({ health, missing }: Pick<DeviceListItemDto, 'health' | 'missing'>) =>
  missing === 'device_missing' || missing === 'provider_missing' ? 'missing' : health.state;
