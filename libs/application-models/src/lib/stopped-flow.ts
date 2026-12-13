/**
 * A flow that cannot run as it is: an old one the update to devices could not convert with certainty, or a pasted or
 * imported one that does not fit. Nothing executes it; an administrator repairs it on the repair screen.
 */

/** What is wrong with one field of one node. The user interface words it; `details` fills the gaps. */
export interface FlowRepairProblem {
  /** Null when the problem is not about one node. */
  nodeId: string | null;
  nodeName: string | null;
  nodeType: string | null;
  /** The setting, as a path such as `payload` or `assignments[0].value`. */
  field: string | null;
  /** The expression or value as it is stored; secrets are masked. */
  expression: string | null;
  code: FlowRepairProblemCode;
  details: Record<string, string | number | null>;
}

export const FLOW_REPAIR_PROBLEM_CODES = [
  /** Two paths bring different data here, so a name has two meanings. Details: `name`, `first`, `second`. */
  'ambiguous_name',
  /** The template uses all data or builds names while it runs. Details: `name`. */
  'dynamic_template',
  /** The template cannot be read. Details: `message`. */
  'broken_template',
  /** The MQTT server is missing. Details: `serverId`. */
  'missing_mqtt_server',
  /** The PC is missing. Details: `deviceId`. */
  'missing_companion_pc',
  /** A setting of the old node is missing or wrong. Details: `message`. */
  'invalid_setting',
  /** A node type of an earlier version. Details: `replacement` (a node type) or null. */
  'old_node_type',
  /** No such node type. */
  'unknown_node_type',
  /** The device is not known here. Details: `provider`, `deviceId`. */
  'unknown_device',
  /** The flow file is from an earlier version. Details: `version`. */
  'old_file_version',
  /** The text is not a flow. Details: `message`. */
  'not_a_flow',
  /** A connection starts or ends nowhere. Details: `edgeId`. */
  'broken_connection',
] as const;
export type FlowRepairProblemCode = (typeof FLOW_REPAIR_PROBLEM_CODES)[number];

/** Stored with a flow the update stopped. Its nodes exist only in `canvas`, as encrypted JSON. */
export interface StoppedFlowRecord {
  stoppedAt: string;
  /** Encrypted JSON `{nodes, edges}` exactly as before the update; old nodes may contain login data. */
  canvas: string;
  problems: FlowRepairProblem[];
}
