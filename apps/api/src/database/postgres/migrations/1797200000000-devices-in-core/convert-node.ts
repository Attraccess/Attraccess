// One old node as the device node that does the same.
import { addHttpAction, type NewAction } from './http-request';
import { addMqttAction, addMqttEvent } from './mqtt';
import type { DeviceBuilder } from './device-builder';
import {
  COMPANION_ACTIONS,
  COMPANION_EVENTS,
  HTTP_SEND,
  MQTT_SEND,
  MQTT_TRIGGER,
  MQTT_WAIT,
  type Data,
  type FlowNode,
} from './flows';
import { oldFailureBehavior } from './old-settings';
import type { Problem } from './problems';
import { InvalidSettingError, invalid, numberSetting } from './settings';
import { BrokenTemplateError } from './template';

const CONTROL = 'output.device.control';
const EVENT = 'input.device.event';
const WAIT = 'processing.device.wait';
/** The longest time a timer can hold. */
const MAX_WAIT_SECONDS = 2_147_483;

export type NodeDevice = { id: string; builder: DeviceBuilder };

export interface ConversionContext {
  servers: ReadonlySet<number>;
  pcs: ReadonlySet<number>;
  /** The HTTP device of the flow's owner, and its MQTT device for a server. Only what is used stays a device. */
  devices: { http(): NodeDevice; mqtt(serverId: unknown): NodeDevice };
  label: string;
  rewrite(expression: string): string;
}

const tooMuch = () => invalid(null, 'The device of this flow cannot hold more actions, events or connections');

const custom = (id: string): Data => ({ provider: 'custom', deviceId: id });

/**
 * A node without a failure behaviour of its own ended its branch at a failure, and the rest went on. A failure output
 * that leads nowhere does exactly that; `log-and-continue` would go on to what follows, such as an unlock after a wait
 * that timed out.
 */
const failureBehaviorOf = (node: FlowNode): string => oldFailureBehavior(node) ?? 'failure-output';

function control(
  { label, rewrite }: ConversionContext,
  device: NodeDevice,
  node: FlowNode,
  { key, arguments: args }: NewAction,
): Data {
  if (key === null) throw tooMuch();
  return {
    ...custom(device.id),
    parts: ['main'],
    action: key,
    ...args.settings(rewrite),
    label,
    failureBehavior: failureBehaviorOf(node),
  };
}

function waitNode(context: ConversionContext, node: FlowNode): Data {
  const device = context.devices.mqtt(node.data.serverId);
  const { data } = node;
  const timeout = numberSetting(data, 'timeoutSeconds', { min: 1, max: MAX_WAIT_SECONDS });
  if (timeout === null) throw invalid('timeoutSeconds', 'The time to wait is missing');
  const event = addMqttEvent(device.builder, data, context.servers, 'subscribeQos');
  if (event === null) throw tooMuch();
  return {
    ...custom(device.id),
    part: 'main',
    waitFor: 'event',
    event,
    timeout,
    onTimeout: 'failure',
    label: context.label,
    failureBehavior: failureBehaviorOf(node),
  };
}

function companion({ deviceId }: Data, pcs: ReadonlySet<number>): Data {
  if (typeof deviceId === 'number' && pcs.has(deviceId)) return { provider: 'companion', deviceId: String(deviceId) };
  const known = typeof deviceId === 'number' || typeof deviceId === 'string' ? deviceId : null;
  throw new InvalidSettingError({
    field: 'deviceId',
    expression: null,
    code: 'missing_companion_pc',
    details: { deviceId: known },
  });
}

function usbFilters(data: Data): Data {
  const filters = (['vendorId', 'productId'] as const).map(
    (key) => [key, numberSetting(data, key, { min: 0 })] as const,
  );
  return Object.fromEntries(filters.flatMap(([key, value]) => (value === null ? [] : [[`filter_${key}`, value]])));
}

function companionTrigger({ type, data }: FlowNode, { pcs, label }: ConversionContext): Data {
  const filters = type.includes('.usb_device_') ? usbFilters(data) : {};
  return { ...companion(data, pcs), part: 'main', event: COMPANION_EVENTS[type], ...filters, label };
}

function converted(node: FlowNode, context: ConversionContext): { type: string; data: Data } {
  const { type, data } = node;
  const { devices, servers, pcs, label } = context;
  if (type === HTTP_SEND) {
    const device = devices.http();
    return { type: CONTROL, data: control(context, device, node, addHttpAction(device.builder, data)) };
  }
  if (type === MQTT_SEND) {
    const device = devices.mqtt(data.serverId);
    return { type: CONTROL, data: control(context, device, node, addMqttAction(device.builder, data, servers)) };
  }
  if (type === MQTT_WAIT) return { type: WAIT, data: waitNode(context, node) };
  if (type === MQTT_TRIGGER) {
    const device = devices.mqtt(data.serverId);
    const event = addMqttEvent(device.builder, data, servers, null);
    if (event === null) throw tooMuch();
    return { type: EVENT, data: { ...custom(device.id), part: 'main', event, label } };
  }
  if (type in COMPANION_EVENTS) return { type: EVENT, data: companionTrigger(node, context) };
  return {
    type: CONTROL,
    // It never failed the flow before, whatever the PC did.
    data: {
      ...companion(data, pcs),
      parts: ['main'],
      action: COMPANION_ACTIONS[type],
      label,
      failureBehavior: 'log-and-continue',
    },
  };
}

/** The new node, or why there is none. */
export function convertNode(node: FlowNode, context: ConversionContext): FlowNode | Problem {
  try {
    return { ...node, ...converted(node, context) };
  } catch (error) {
    if (error instanceof InvalidSettingError) return error.problem;
    if (!(error instanceof BrokenTemplateError)) throw error;
    return { field: null, expression: null, code: 'broken_template', details: { message: error.message } };
  }
}

export const isProblem = (result: FlowNode | Problem): result is Problem => 'code' in result;
