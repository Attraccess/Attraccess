import { isProfileAttribute } from '@attraccess/matter-contract';
import { ApiError } from '../api-error';

/**
 * Clusters that hold who may control the device and how it joins fabrics: never written through `attributes.write`,
 * whatever the plugin asks.
 */
export const WRITE_DENIED_CLUSTERS: ReadonlySet<number> = new Set([
  0x001e, // Binding
  0x001f, // Access Control
  0x0030, // General Commissioning
  0x0031, // Network Commissioning
  0x003c, // Administrator Commissioning
  0x003e, // Operational Credentials
  0x003f, // Group Key Management
]);

/**
 * Refuses a write the plugin's profiles never make: an attribute outside the profile clusters the sidecar forwards
 * (`PROFILE_CLUSTERS` in `@attraccess/matter-contract`, the same rule as reads), and any attribute of a security or
 * fabric cluster. Nothing is sent.
 */
export function assertWritable(target: { clusterId: number; attributeId: number }): void {
  if (WRITE_DENIED_CLUSTERS.has(target.clusterId) || !isProfileAttribute(target.clusterId, target.attributeId)) {
    throw new ApiError('validation_failed', 'Only the profile attributes of a device can be written.');
  }
}
