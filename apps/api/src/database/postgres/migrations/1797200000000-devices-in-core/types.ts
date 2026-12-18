// What this migration writes, as it was when the migration was made. Local on purpose: a migration is frozen, so it must
// not follow the types of the product. This is the combined shape of `custom_device` that 1797600000000 reads.

export interface CustomDeviceHeader {
  name: string;
  value: string | null;
  secret: boolean;
}

export type CustomDeviceLogin =
  | { type: 'none' }
  | { type: 'basic'; username: string; password: string | null }
  | { type: 'bearer'; token: string | null };

export type CustomDeviceConnection =
  | { id: string; kind: 'mqtt'; serverId: number }
  | { id: string; kind: 'http'; baseUrl: string; login: CustomDeviceLogin; headers: CustomDeviceHeader[] };

export type CustomDeviceArgument = { key: string; name: string; required: boolean; type: string } & Record<
  string,
  unknown
>;

export interface CustomDeviceHttpRequest {
  kind: 'http';
  connectionId: string | null;
  method: string;
  path: string;
  headers: CustomDeviceHeader[];
  body: string;
}

export interface CustomDeviceMqttRequest {
  kind: 'mqtt';
  connectionId: string;
  topic: string;
  payload: string;
  qos: 0 | 1 | 2 | null;
  retain: boolean | null;
  reply: { topic: string; timeoutSeconds: number } | null;
}

export interface CustomDeviceActionDefinition {
  key: string;
  name: string;
  arguments: CustomDeviceArgument[];
  request: CustomDeviceHttpRequest | CustomDeviceMqttRequest;
  waitForAnswer: boolean;
  timeoutSeconds: number | null;
}

export interface CustomDeviceEventDefinition {
  key: string;
  name: string;
  connectionId: string;
  topic: string;
  qos: 0 | 1 | 2 | null;
  includeRetained: boolean;
  match: { path: string | null; value: string } | null;
}

export interface CustomDeviceDefinition {
  type: string;
  model: string | null;
  discoveryId: string | null;
  connections: CustomDeviceConnection[];
  availability: {
    connectionId: string;
    topic: string;
    path: string | null;
    online: string;
    offline: string;
  } | null;
  states: Record<string, unknown>[];
  events: CustomDeviceEventDefinition[];
  actions: CustomDeviceActionDefinition[];
}

export type FlowRepairProblemCode =
  | 'ambiguous_name'
  | 'no_replacement'
  | 'answer_may_set_value'
  | 'dynamic_template'
  | 'broken_template'
  | 'missing_mqtt_server'
  | 'missing_companion_pc'
  | 'invalid_setting'
  | 'old_node_type'
  | 'unknown_node_type'
  | 'wrong_flow_kind'
  | 'unknown_device'
  | 'old_file_version'
  | 'not_a_flow'
  | 'broken_connection';

export interface FlowRepairProblem {
  nodeId: string | null;
  nodeName: string | null;
  nodeType: string | null;
  field: string | null;
  expression: string | null;
  code: FlowRepairProblemCode;
  details: Record<string, string | number | null>;
}

export interface StoppedDeviceNode {
  nodeId: string;
  type: string;
  data: Record<string, unknown>;
}

/** What is stored with a flow that was stopped. */
export interface StoppedFlowRecord {
  stoppedAt: string;
  canvas: string;
  problems: FlowRepairProblem[];
  receivers: { nodeId: string; name: string }[];
  deviceNodes: StoppedDeviceNode[];
}
