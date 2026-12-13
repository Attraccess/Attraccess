import type { FlowScope } from '@attraccess/application-models';

/** A device node as it is saved, with the flow it is in. */
export interface SavedDeviceNode {
  id: string;
  type: string;
  data: Readonly<Record<string, unknown>>;
  flow: {
    id: number;
    name: string;
    enabled: boolean;
    /** It waits for its repair and does not run. */
    stopped: boolean;
    scope: FlowScope;
    resourceId: number | null;
    resourceName: string | null;
  };
}

export interface DeviceFlowLookup {
  /**
   * The device nodes of every flow that match, oldest flow first. Switched-off and stopped flows count; global ones count unless
   * `resourceId` narrows it down to the flows of one resource.
   */
  findDeviceNodes(query: { provider?: string; deviceId?: string; resourceId?: number }): Promise<SavedDeviceNode[]>;
}

export const DEVICE_FLOW_LOOKUP = Symbol.for('attraccess.devices.flow-lookup');
