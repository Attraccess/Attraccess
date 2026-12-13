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
  /** Two paths bring different data here, so a name has two meanings. Details: `name`, `first`, `second`:
   * the IDs (`flowId:nodeId`) of the nodes that bring the data, null for what the run started with or a node set. */
  'ambiguous_name',
  /** The old data had this value, and the new data has it nowhere. Details: `name`. */
  'no_replacement',
  /** A request before the node may have set this value with its answer; nobody can tell. Details: `name`. */
  'answer_may_set_value',
  /** The template uses all data or builds names while it runs. Details: `name`. */
  'dynamic_template',
  /** The template cannot be read. Details: `message`. */
  'broken_template',
  /** The MQTT server is missing. Details: `serverId`. */
  'missing_mqtt_server',
  /** The PC is missing. Details: `deviceId`. */
  'missing_companion_pc',
  /** A setting of the old node is missing or wrong. Details: `message`, and `messageDe` when there is a German one. */
  'invalid_setting',
  /** A node type of an earlier version. Details: `replacement` (a node type) or null. */
  'old_node_type',
  /** No such node type. */
  'unknown_node_type',
  /** The node does not work in this kind of flow. Details: `scope`: `resource` or `global`. */
  'wrong_flow_kind',
  /** The device is not known here. Details: `provider`, `providerName`, `deviceId`. */
  'unknown_device',
  /** The flow file is from an earlier version. Details: `version`, null when the file names none. */
  'old_file_version',
  /** The text is not a flow. Details: `message`, and `reason` for what the user interface has words for:
   * `not_json`, `no_nodes`, `newer_version`. */
  'not_a_flow',
  /** A connection starts or ends nowhere, or at an input or output the node does not have. Details: `edgeId`,
   * `source`, `sourceHandle`, `target`, `targetHandle`. */
  'broken_connection',
] as const;
export type FlowRepairProblemCode = (typeof FLOW_REPAIR_PROBLEM_CODES)[number];

/** Stored with a flow the update stopped. Its nodes exist only in `canvas`, as encrypted JSON. */
export interface StoppedFlowRecord {
  stoppedAt: string;
  /** Encrypted JSON `{nodes, edges}` exactly as before the update; old nodes may contain login data. */
  canvas: string;
  problems: FlowRepairProblem[];
  /** Its "Receive from flow" nodes, so a flow that sends here can say that this one is stopped. */
  receivers: { nodeId: string; name: string }[];
  /** What it uses of devices, so nobody deletes one its repair needs without being told. */
  deviceNodes: StoppedDeviceNode[];
}

/** A node of a stopped flow as the device node it would have become: only what names the device and its parts. */
export interface StoppedDeviceNode {
  nodeId: string;
  type: string;
  data: Record<string, unknown>;
}

/** What lists and pages show of a stopped flow. */
export interface StoppedFlowSummary {
  stoppedAt: string;
  problemCount: number;
}
