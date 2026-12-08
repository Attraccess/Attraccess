import { z } from 'zod';

/**
 * Who an observation is about, as the device described itself when the sidecar observed it. For a bridged endpoint
 * these are the bridged device's facts.
 */
export const deviceFactsSchema = z.strictObject({
  uniqueId: z.string().max(32).nullable(),
  nodeLabel: z.string().max(32).nullable(),
  vendorName: z.string().max(32).nullable(),
  productName: z.string().max(32).nullable(),
  serialNumber: z.string().max(32).nullable(),
});
export type DeviceFacts = z.infer<typeof deviceFactsSchema>;
