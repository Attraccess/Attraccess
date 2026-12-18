// How a device is, as the device pages show it: the same in the answers of the API and on the live topic.
import type { DeviceDescription, DeviceHealth } from '@attraccess/plugins-backend-sdk';
import { UNKNOWN_HEALTH, type DeviceModel } from './device-model';

/**
 * What the provider reported last while it observes the device and is heard; otherwise what the description says.
 * `description`: null for a device that is missing.
 */
export function shownHealth(
  description: DeviceDescription | null,
  model: Pick<DeviceModel, 'known' | 'interruption' | 'health'> | null,
): DeviceHealth {
  if (!description) return UNKNOWN_HEALTH;
  return model?.known && model.interruption === null ? model.health : description.health;
}
