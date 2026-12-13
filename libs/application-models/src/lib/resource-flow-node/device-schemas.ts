import { z } from 'zod';

/**
 * What every device node saves. Which other settings there are, and which values they may have, depends on the device:
 * the API checks them against what its provider describes.
 */
export const DeviceNodeDataSchema = z.looseObject({
  /** Who offers the device: a plugin's name, or a provider of Attraccess itself. */
  provider: z.string().optional(),
  deviceId: z.string().optional(),
  /** The name later nodes find the result under. */
  label: z.string().optional(),
});

export type DeviceNodeData = z.infer<typeof DeviceNodeDataSchema>;
