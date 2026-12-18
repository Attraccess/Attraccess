/**
 * The wizard view of a flow ("simple mode"): which devices a resource switches at the start and the end of a usage
 * session, and whether it is marked unhealthy while a device cannot be reached. It maps to and from the ordinary nodes
 * and edges of a flow, see `toGraph` and `fromGraph`.
 */

/** One device action with its arguments (the settings `arg_<key>` of the control node, without the prefix). */
export interface SimpleFlowAction {
  action: string;
  args: Record<string, unknown>;
}

/** A device and one of its parts, with what happens to it when a usage session starts and ends. */
export interface SimpleFlowDevice {
  provider: string;
  deviceId: string;
  part: string;
  /** Null: nothing happens at the start. */
  start: SimpleFlowAction | null;
  /** Null: nothing happens at the end. */
  end: SimpleFlowAction | null;
}

export interface SimpleFlowConfig {
  devices: SimpleFlowDevice[];
  /** Marks the resource unhealthy while a device is unreachable or faulted, and healthy again when it is reachable. */
  healthMonitoring: boolean;
}

/** A node as the canvas saves it. */
export interface SimpleFlowGraphNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data?: Record<string, unknown> | null;
}

export interface SimpleFlowGraphEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface SimpleFlowGraph {
  nodes: SimpleFlowGraphNode[];
  edges: SimpleFlowGraphEdge[];
}

/** Something the wizard cannot show, which switching back to simple mode removes. */
export type SimpleFlowRemoval =
  | { kind: 'node'; nodeId: string; nodeType: string; label?: string }
  | {
      kind: 'setting';
      nodeId: string;
      nodeType: string;
      label?: string;
      /** The name of the setting in the node's data. */
      setting: string;
    }
  | { kind: 'edge'; edgeId: string; source: string; target: string };

export interface SimpleFlowReading {
  config: SimpleFlowConfig;
  /** Empty exactly when the graph fits the wizard. */
  removed: SimpleFlowRemoval[];
}
