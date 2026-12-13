// What each node of the old version did to the data of a run, and what its replacement does.
import { toPath } from 'lodash-es';
import { oldFailureBehavior } from './old-settings';
import {
  FLOW_ERROR,
  freshShape,
  mayReportError,
  withName,
  withNestedValue,
  withReplacedData,
  withReportedError,
  withResult,
  withRootName,
  type Shape,
} from './data-shape';
import { COMPANION_ACTIONS, COMPANION_EVENTS, HTTP_SEND, MQTT_SEND, MQTT_TRIGGER, MQTT_WAIT } from './flows';
import type { FlowNode } from './flows';

export type Output = { handle: string; shape: Shape };

const SESSION_NAMES = [
  ...['id', 'usageAction', 'resourceId', 'userId', 'startTime', 'startNotes', 'endTime', 'endNotes', 'usageInMinutes'],
  ...['projectId', 'previousUsageId', 'projectSwitchCharging', 'sessionStartTime', 'isFinalized', 'lifecyclePending'],
  ...['supervisorUserId', 'sessionDurationCreditsPerMinute', 'operatingDurationCreditsPerMinute', 'creditsPerUsage'],
  ...['billingFactor', 'meterRates', 'attributedOperatingDurationInMinutes', 'autoEndAt', 'maxAutoEndAt'],
  ...['estimatedDurationMinutes', 'autoEndWarnedOffsetMinutes', 'user', 'project', 'supervisorUser'],
  ...['formSubmissions', 'billingTransaction', 'activeSessions', 'newUser', 'oldUser', 'takeOverTime', 'usageId'],
  ...['newUsageId', 'previousProjectId', 'newProjectId', 'previousProject', 'newProject', 'switchTime', 'changeTime'],
];
const MAINTENANCE_NAMES = ['event', 'maintenance', 'maintenanceRequest'];
const DOOR_NAMES = ['event', 'usage', 'user'];

const TRIGGERS: Readonly<Record<string, readonly string[]>> = {
  'input.button': ['usageId'],
  'input.resource.usage.started': SESSION_NAMES,
  'input.resource.usage.stopped': SESSION_NAMES,
  'input.resource.usage.takeover': SESSION_NAMES,
  'input.resource.usage.project-switched': SESSION_NAMES,
  'input.resource.usage.project-reassigned': SESSION_NAMES,
  'input.resource.door.unlocked': DOOR_NAMES,
  'input.resource.door.locked': DOOR_NAMES,
  'input.resource.door.unlatched': DOOR_NAMES,
  'input.resource.activity.no-activity': [],
  'input.variable.changed': ['change'],
  'input.resource.health.changed': ['event', 'health'],
  'input.resource.maintenance.created': MAINTENANCE_NAMES,
  'input.resource.maintenance.finished': MAINTENANCE_NAMES,
  'input.resource.maintenance-request.created': MAINTENANCE_NAMES,
  'input.resource.metering.start': ['metering'],
  'input.resource.metering.collect': ['metering'],
};
const BILLING_ITEM = ['name', 'description', 'externalReference', 'unitPrice', 'quantity'];
const MESSAGE_NAMES = ['topic', 'payload'];
const COMPANION_NAMES = [
  ...['idleSeconds', 'platform', 'appName', 'bundleId', 'pid'],
  ...['vendorId', 'productId', 'manufacturer', 'product', 'serialNumber'],
];

/** The data a run starts with at this node; null when no run starts here. */
export function startShape(node: FlowNode, producer: string): Shape | null {
  if (node.type === MQTT_TRIGGER) {
    const shape = withReplacedData(withResult(freshShape([]), producer, { failed: false }), producer, MESSAGE_NAMES);
    return withName(shape, 'serverId', { kind: 'literal', text: String(node.data.serverId) });
  }
  if (node.type in COMPANION_EVENTS) {
    return withReplacedData(withResult(freshShape([]), producer, { failed: false }), producer, COMPANION_NAMES);
  }
  return node.type in TRIGGERS ? freshShape(TRIGGERS[node.type]) : null;
}

const failureShape = (shape: Shape, producer: string): Shape =>
  withRootName(withResult(shape, producer, { failed: true }), FLOW_ERROR);

/** The outputs of a converted node that fails as its settings say. Without the setting a path ends at a failure. */
function withFailures(node: FlowNode, shape: Shape, producer: string, done: Shape): Output[] {
  const behavior = oldFailureBehavior(node);
  if (behavior === 'failure-output') {
    return [
      { handle: 'output', shape: done },
      { handle: 'failure', shape: failureShape(shape, producer) },
    ];
  }
  if (behavior !== 'log-and-continue') return [{ handle: 'output', shape: done }];
  const failed = withReportedError(withResult(shape, producer, { failed: true }), producer);
  return [
    { handle: 'output', shape: mayReportError(done, producer) },
    { handle: 'output', shape: failed },
  ];
}

export const replyTopicOf = ({ data }: FlowNode): string =>
  typeof data.responseTopic === 'string' ? data.responseTopic.trim() : '';

function httpOutputs(node: FlowNode, shape: Shape, producer: string): Output[] {
  const ran = withResult(shape, producer, { failed: false });
  if (node.data.completionBehavior === 'dispatch') return withFailures(node, shape, producer, ran);
  const answer = withReplacedData(ran, producer, null);
  const behavior = oldFailureBehavior(node);
  if (behavior === 'failure-output') {
    return [
      { handle: 'output', shape: answer },
      { handle: 'failure', shape: failureShape(shape, producer) },
    ];
  }
  // With log-and-continue a name after a failed request means its answer, which is empty then.
  return [{ handle: 'output', shape: behavior === 'log-and-continue' ? mayReportError(answer, producer) : answer }];
}

function mqttSendOutputs(node: FlowNode, shape: Shape, producer: string): Output[] {
  const ran = withResult(shape, producer, { failed: false });
  const done = replyTopicOf(node) ? withName(ran, 'response', { kind: 'at', producer, whole: true }) : ran;
  return withFailures(node, shape, producer, done);
}

function companionOutputs(shape: Shape, producer: string): Output[] {
  const told = withReportedError(withResult(shape, producer, { failed: false }), producer);
  return [{ handle: 'output', shape: withName(told, 'companion', { kind: 'at', producer, whole: true }) }];
}

type Entry = { key?: unknown; payloadPath?: unknown };
export const listOf = (value: unknown): Entry[] => (Array.isArray(value) ? value.filter((entry) => entry) : []);

/** A node wrote a value to one place. The next write of the same node finds the data like this. */
export function withWrite(shape: Shape, key: unknown): Shape {
  const [root, ...rest] = toPath(String(key ?? ''));
  if (root === undefined) return shape;
  return rest.length === 0 ? withRootName(shape, root) : withNestedValue(shape, root);
}

const withWrites = (shape: Shape, keys: readonly unknown[]): Shape => keys.reduce<Shape>(withWrite, shape);

export function outputsOf(node: FlowNode, shape: Shape, producer: string): Output[] | null {
  const { type, data } = node;
  if (type === HTTP_SEND) return httpOutputs(node, shape, producer);
  if (type === MQTT_SEND) return mqttSendOutputs(node, shape, producer);
  if (type === MQTT_WAIT) {
    const ran = withResult(shape, producer, { failed: false });
    return withFailures(node, shape, producer, withReplacedData(ran, producer, MESSAGE_NAMES));
  }
  if (type in COMPANION_ACTIONS) return companionOutputs(shape, producer);
  if (type === 'processing.set-payload') {
    const keys = listOf(data.entries).map(({ key }) => key);
    return [{ handle: 'output', shape: withWrites(shape, keys) }];
  }
  if (type === 'processing.variables.get') {
    const keys = listOf(data.variables).map(({ payloadPath }) => payloadPath);
    return [{ handle: 'output', shape: withWrites(shape, keys) }];
  }
  if (type === 'output.resource.billing.calculation.set-additional-items') {
    return [{ handle: 'output', shape: freshShape(BILLING_ITEM) }];
  }
  if (type === 'output.resource.usage.end-session') {
    return [
      { handle: 'output', shape },
      { handle: 'failure', shape: withRootName(shape, FLOW_ERROR) },
    ];
  }
  return null;
}
