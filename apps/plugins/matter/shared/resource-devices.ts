// Response of `GET /api/matter/resources/:id/devices` (ATT-1556), shared by the backend and the resource page tile.
// The devices are those the resource's own flows name in a Matter control node. Nothing is stored: the fabric stays
// the source of truth for the devices, the node config the only link to the resource (ATT-1505).
import type { HealthState } from './devices';

/** A flow node that names the device. */
export interface MatterResourceFlowUse {
  /** The flow node's id (not the Matter node ID). */
  flowNodeId: string;
  flowId: number | null;
  flowName: string | null;
  /** The flow editor with the node selected. */
  href: string;
}

/** A battery of the device, as the Batteries tab reads it. */
export interface MatterResourceBattery {
  endpointId: number;
  name: string;
  percent: number | null;
  chargeLevel: 'ok' | 'warning' | 'critical' | null;
  /** Low, critical, to replace or a charging fault. */
  attention: boolean;
}

export interface MatterResourceDevice {
  nodeId: string;
  name: string;
  productName: string | null;
  vendorName: string | null;
  /** `unknown` while the sidecar cannot say. */
  health: {
    state: HealthState;
    since: string | null;
    lastContactAt: string | null;
    fault: { code: string } | null;
  };
  batteries: MatterResourceBattery[];
  /** The endpoints the flow nodes target. */
  endpointIds: number[];
  flows: MatterResourceFlowUse[];
}

/** A node ID a flow names that is no longer in the fabric. */
export interface MatterMissingDevice {
  nodeId: string;
  flows: MatterResourceFlowUse[];
}

export interface MatterResourceDevices {
  resourceId: number;
  /** False when the sidecar could not be asked: every device is `unknown`, and none is reported missing. */
  sidecarAvailable: boolean;
  devices: MatterResourceDevice[];
  missing: MatterMissingDevice[];
}
