/**
 * The clusters whose attribute reports the sidecar forwards as `device.state` and includes in snapshots: the clusters
 * the plugin's standard profiles read (ATT-1009, ATT-1548), the power source, reachability and who administers the
 * device. Everything else stays in the matter.js cache; events are forwarded for every cluster.
 *
 * The same set decides which attributes `attributes.read` may read and `attributes.write` may write (the sidecar's
 * write guard adds its own denied clusters). Both sides depend on it: the sidecar (forwarding, reads, write guard) and
 * the plugin's profile catalogue, whose unit test fails when a profile reads or writes anything outside it. Changing
 * it is a contract change; it is published as `x-profile-attributes` in the OpenAPI artifact.
 */
export const PROFILE_CLUSTERS: ReadonlyMap<number, ReadonlySet<number> | 'all'> = new Map<
  number,
  ReadonlySet<number> | 'all'
>([
  [0x0006, 'all'], // On/Off
  [0x0008, 'all'], // Level Control
  [0x0045, 'all'], // Boolean State
  [0x0406, 'all'], // Occupancy Sensing
  [0x0402, 'all'], // Temperature Measurement
  [0x0405, 'all'], // Relative Humidity Measurement
  [0x0101, 'all'], // Door Lock
  [0x002f, 'all'], // Power Source
  [0x0090, 'all'], // Electrical Power Measurement
  [0x0091, 'all'], // Electrical Energy Measurement
  [0x0102, 'all'], // Window Covering
  [0x0300, 'all'], // Color Control
  [0x0081, 'all'], // Valve Configuration and Control
  [0x0202, 'all'], // Fan Control
  [0x005c, 'all'], // Smoke CO Alarm
  [0x005b, 'all'], // Air Quality
  [0x040d, 'all'], // Carbon Dioxide Concentration Measurement
  [0x042a, 'all'], // PM2.5 Concentration Measurement
  [0x042c, 'all'], // PM1 Concentration Measurement
  [0x042d, 'all'], // PM10 Concentration Measurement
  [0x042e, 'all'], // TVOC Concentration Measurement
  [0x0400, 'all'], // Illuminance Measurement
  [0x0403, 'all'], // Pressure Measurement
  [0x0404, 'all'], // Flow Measurement
  [0x0028, new Set([0x0011])], // Basic Information (root endpoint): reachable
  [0x0039, new Set([0x0011])], // Bridged Device Basic Information: reachable
  [0x003e, new Set([0x0002, 0x0003])], // Operational Credentials: supported and commissioned fabrics
]);

/** Global attributes (0xFFF8..0xFFFD) describe the cluster, not the device's state. */
const GLOBAL_ATTRIBUTE_FLOOR = 0xfff8;

export function isProfileAttribute(clusterId: number, attributeId: number): boolean {
  if (attributeId >= GLOBAL_ATTRIBUTE_FLOOR) return false;
  const attributes = PROFILE_CLUSTERS.get(clusterId);
  if (attributes === undefined) return false;
  return attributes === 'all' || attributes.has(attributeId);
}
