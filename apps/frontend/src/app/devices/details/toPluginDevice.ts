import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';

/** The device as plugins' tabs and sections know it. */
export const toPluginDevice = (device: DeviceDetailsDto): PluginDeviceDetails => ({
  provider: device.provider,
  id: device.id,
  name: device.name,
  type: device.type,
  model: device.model,
  removable: device.removable,
  renamable: device.renamable,
  health: device.health,
});
