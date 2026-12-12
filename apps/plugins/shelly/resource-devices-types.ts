// Response of `GET /api/shelly/resources/:id/devices` (ATT-1556), shared by the backend and the resource page tile.
// The devices are those the resource's own flows name in a Shelly control node; no link is stored.

/** A flow node that names the device. */
export interface ShellyResourceFlowUse {
  nodeId: string;
  flowId: number | null;
  flowName: string | null;
  /** The flow editor with the node selected. */
  href: string;
}

/** Result of the live probe (`GET /shelly`, bounded and cached server-side). */
export type ShellyReachability = 'online' | 'offline' | 'unknown';

export interface ShellyResourceDevice {
  deviceId: number;
  name: string;
  model: string | null;
  generation: number | null;
  ipAddress: string;
  authState: 'unknown' | 'none' | 'required';
  adminPasswordState: 'missing' | 'stored' | 'rejected';
  reachability: ShellyReachability;
  /** Why the probe failed, when it did. */
  probeError: string | null;
  /** When the device was probed (the answer may come from the cache). */
  checkedAt: string | null;
  flows: ShellyResourceFlowUse[];
}

/** A device id a flow names that is not in the registry any more. */
export interface ShellyMissingDevice {
  deviceId: number;
  flows: ShellyResourceFlowUse[];
}

export interface ShellyResourceDevices {
  resourceId: number;
  devices: ShellyResourceDevice[];
  missing: ShellyMissingDevice[];
}
