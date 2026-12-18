import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { useMemo } from 'react';

/**
 * The device as plugins' tabs and sections know it, kept while none of these fields change: live values come in up to
 * ten times a second, and the Settings tab and the plugin tabs, which get only this, need not render again for them.
 */
export function usePluginDevice(device: DeviceDetailsDto): PluginDeviceDetails {
  const { provider, id, name, type, model, removable, renamable } = device;
  const { state, reason, since } = device.health;
  return useMemo(
    () => ({ provider, id, name, type, model, removable, renamable, health: { state, reason, since } }),
    [provider, id, name, type, model, removable, renamable, state, reason, since],
  );
}
