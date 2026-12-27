import type { HostDevice } from './api';

/** Why the linked Zigbee device cannot take part in a replacement any more. */
export type LostReason = 'plugin' | 'device' | 'unreadable';

const MISSING: Record<string, LostReason> = { provider_missing: 'plugin', provider_unavailable: 'unreadable' };

/** Null while the device is there, or while that cannot be told. */
export function lostReason(
  device: HostDevice | undefined,
  error: Error | null,
  pluginMissing: boolean,
): LostReason | null {
  if (device?.missing) return MISSING[device.missing] ?? 'device';
  // The host knows nothing of it and no flow names it.
  if ((error as (Error & { status?: number }) | null)?.status !== 404) return null;
  return pluginMissing ? 'plugin' : 'device';
}
