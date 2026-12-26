import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { useMemo } from 'react';

/**
 * The device as plugins' tabs and sections know it, kept while none of these fields change: live values come in up to
 * ten times a second, and the Settings tab and the plugin tabs, which get only this, need not render again for them.
 */
export function usePluginDevice(device: DeviceDetailsDto): PluginDeviceDetails {
  const { provider, id, name, removable, renamable } = device;
  const { state, reason, since } = device.health;
  // A new list with the same codes is no change.
  const features = device.features?.join('\n') ?? '';
  return useMemo(
    () => ({
      provider,
      id,
      name,
      removable,
      renamable,
      features: features ? features.split('\n') : [],
      health: { state, reason, since },
    }),
    [provider, id, name, removable, renamable, features, state, reason, since],
  );
}
