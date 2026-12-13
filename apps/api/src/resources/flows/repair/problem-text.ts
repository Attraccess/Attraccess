import type { FlowRepairProblem, FlowRepairProblemCode } from '@attraccess/application-models';

type Details = FlowRepairProblem['details'];

const from = (nodeKey: Details[string]) => (nodeKey === null ? 'what started the flow' : `node ${nodeKey}`);
const name = ({ name }: Details) => (name === null || name === '*' ? 'a name' : `"${name}"`);

/** What an AI has to know about each problem, in English. The user interface has its own texts. */
const TEXTS: Readonly<Record<FlowRepairProblemCode, (details: Details) => string>> = {
  ambiguous_name: (details) =>
    `${name(details)} means different things, depending on the path the run took here: it can come from ${from(details.first)} or from ${from(details.second)} (written as flow ID:node ID). Use the label of the node whose value is meant, or split the paths.`,
  no_replacement: (details) =>
    `The old flow read ${name(details)} here. The new data has no such value. Build it with "processing.set-payload" from what is available.`,
  answer_may_set_value: (details) =>
    `The answer of the request or message before this node could set ${name(details)} of it. If the node uses its own fixed value, keep the setting as it is. If the answer brought the value, put it into the payload under this name with "processing.set-payload" before the node.`,
  dynamic_template: () =>
    'The template uses all flow data at once or builds names while it runs. Name each value it needs.',
  broken_template: ({ message }) => `The template cannot be read: ${message}`,
  missing_mqtt_server: ({ serverId }) => `The MQTT server ${serverId ?? ''} of this node no longer exists.`,
  missing_companion_pc: ({ deviceId }) => `The PC ${deviceId ?? ''} of this node no longer exists.`,
  invalid_setting: ({ message }) => String(message),
  old_node_type: ({ replacement }) =>
    `This node type no longer exists.${replacement ? ` Use "${replacement}" with an action, event or state of a device.` : ''}`,
  unknown_node_type: () => 'There is no such node type.',
  wrong_flow_kind: ({ scope }) =>
    `This node cannot be used in ${scope === 'global' ? 'global flows' : 'flows of a resource'}.`,
  unknown_device: ({ provider, deviceId }) =>
    `There is no device "${deviceId}" of "${provider}" here. Choose one of the available devices.`,
  old_file_version: () => 'The flow is in the format of an earlier version. The answer has to be version 2.',
  not_a_flow: ({ message }) => String(message),
  broken_connection: ({ edgeId, source, sourceHandle, target, targetHandle }) =>
    `The connection ${edgeId} from ${source} (${sourceHandle ?? 'no output'}) to ${target} (${targetHandle ?? 'no input'}) does not fit: a node, output or input is missing.`,
};

export function problemText({
  nodeId,
  nodeName,
  nodeType,
  field,
  expression,
  code,
  details,
}: FlowRepairProblem): string {
  const node = nodeId === null ? [] : [`node ${nodeId}${nodeName ? ` "${nodeName}"` : ''} (${nodeType})`];
  const setting = field === null ? [] : [`setting "${field}"`];
  const place = [...node, ...setting].join(', ');
  const shown = expression === null ? '' : `\n  Value: ${expression}`;
  // The problem may have been sent back by the browser.
  const text = Object.hasOwn(TEXTS, code) ? TEXTS[code](details) : code;
  return `- ${place ? `${place}: ` : ''}${text}${shown}`;
}
