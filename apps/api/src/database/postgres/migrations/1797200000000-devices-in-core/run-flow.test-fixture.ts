// Runs flows on paper, as the old version did and as the new one does, and notes what every node sends, stores or
// compares. Equal notes mean that a converted flow behaves as before.
import type { CustomDeviceActionDefinition, CustomDeviceDefinition } from './types';
import { get, set } from 'lodash-es';
import { compileFlowTemplate } from '../../../../resources/flows/execution/flow-template';
import { payloadPath } from '../../../../resources/flows/node-executors/payload-path';
import { oldFailureBehavior } from './old-settings';
import { COMPANION_ACTIONS, HTTP_SEND, MQTT_SEND, MQTT_WAIT, type Data, type Flow, type FlowNode } from './flows';
import { fieldName, fieldsOf } from './node-fields';

export type Note = { node: string; did: Record<string, unknown> };
/** What a node gets: the answer, message or reply, or that it fails. */
export type Answers = Readonly<Record<string, { data?: unknown; fails?: boolean }>>;

const RESOURCE = { id: 7, name: 'Laser <1>', metadata: { topic: 'laser' } };
const VARIABLES = { flow: {}, resource: { limit: 40 }, global: {} };

type Payload = unknown;
type Continued = { handle: string; payload: Payload }[];
type Step = (node: FlowNode, payload: Payload, note: (did: Record<string, unknown>) => void) => Continued;

const isRecord = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const withResource = (payload: Payload): Payload => (isRecord(payload) ? { ...payload, resource: RESOURCE } : payload);
function render(template: unknown, payload: Payload): string {
  const data = isRecord(payload) ? { ...payload, variables: VARIABLES } : payload;
  try {
    return compileFlowTemplate(String(template ?? ''), data as object);
  } catch (error) {
    return `failed: ${String(error)}`;
  }
}
const flowError = { kind: 'transport-dispatch', message: 'no answer' };

function run(
  flow: { nodes: FlowNode[]; edges: Flow['edges'] },
  start: { node: string; payload: Payload },
  step: Step,
): Note[] {
  const notes: Note[] = [];
  const visit = (id: string, incoming: Payload, hops: number): void => {
    const node = flow.nodes.find((candidate) => candidate.id === id);
    if (!node || hops > 12) return;
    const payload = withResource(incoming);
    for (const next of step(node, payload, (did) => notes.push({ node: id, did }))) follow(id, next, hops + 1);
  };
  const follow = (id: string, { handle, payload }: Continued[number], hops: number): void => {
    for (const edge of flow.edges)
      if (edge.source === id && (edge.sourceHandle ?? 'output') === handle) visit(edge.target, payload, hops);
  };
  follow(start.node, { handle: 'output', payload: withResource(start.payload) }, 0);
  return notes;
}

/** How a version reads a path in the data: as it is written, or as the names it stands for. */
type PathIn = (data: unknown, path: string) => string | string[];
const asWritten: PathIn = (_data, path) => path;

/** The nodes both versions have. */
function stay(
  node: FlowNode,
  payload: Payload,
  note: (did: Record<string, unknown>) => void,
  pathIn: PathIn,
): Continued {
  const read = (path: unknown) => get(payload, pathIn(payload, String(path)), '');
  const fields = Object.fromEntries(
    fieldsOf(node)
      .filter(({ kind }) => kind === 'template')
      .map((field) => [fieldName(field), render(field.value, payload)]),
  );
  const { data, type } = node;
  if (type === 'processing.if') {
    const compared = data.comparisonValueIsPath ? read(data.comparisonValue) : data.comparisonValue;
    const value = read(data.path);
    note({ value, compared: String(compared) });
    return [{ handle: String(value) === String(compared) ? 'output-true' : 'output-false', payload }];
  }
  if (type === 'processing.set-payload') {
    const entries = (data.entries as { key: string; value: string }[]).map(
      ({ key, value }) => [key, render(value, payload)] as const,
    );
    note(Object.fromEntries(entries.map(([, text], index) => [index, text])));
    return [{ handle: 'output', payload: written(payload, entries, pathIn) }];
  }
  note(fields);
  if (type !== 'processing.variables.get') return [{ handle: 'output', payload }];
  const variables = data.variables as { key: string; payloadPath: string }[];
  const values = variables.map((item) => [item.payloadPath, `stored ${render(item.key, payload)}`] as const);
  return [{ handle: 'output', payload: written(payload, values, pathIn) }];
}

function written(payload: Payload, entries: readonly (readonly [path: string, text: string])[], pathIn: PathIn): Data {
  const next = isRecord(payload) ? structuredClone(payload) : {};
  for (const [path, text] of entries) set(next, pathIn(next, path), text);
  return next;
}

const failed = (payload: Payload, failureBehavior: string | null): Continued => {
  if (failureBehavior === 'failure-output')
    return [{ handle: 'failure', payload: { ...(payload as object), flowError } }];
  return failureBehavior === 'log-and-continue' ? [{ handle: 'output', payload }] : [];
};

export function runOld(flow: Flow, start: { node: string; payload: Payload }, answers: Answers): Note[] {
  return run(flow, start, (node, payload, note) => {
    const { type, data, id } = node;
    const { data: answer, fails } = answers[id] ?? {};
    const texts = Object.fromEntries(fieldsOf(node).map((field) => [fieldName(field), render(field.value, payload)]));
    const on = (done: Payload): Continued =>
      fails ? failed(payload, oldFailureBehavior(node)) : [{ handle: 'output', payload: done }];
    if (type === HTTP_SEND) {
      note(texts);
      if (data.completionBehavior === 'dispatch') return [{ handle: 'output', payload }];
      // The one accepted difference: after a failed request that is only logged, names are empty.
      return fails && oldFailureBehavior(node) === 'log-and-continue'
        ? [{ handle: 'output', payload: {} }]
        : on(answer);
    }
    if (type === MQTT_SEND) {
      note(texts);
      return on(data.responseTopic ? { ...(payload as object), response: answer } : payload);
    }
    if (type === MQTT_WAIT) return on(answer);
    if (type in COMPANION_ACTIONS)
      return [{ handle: 'output', payload: { ...(payload as object), companion: answer } }];
    return stay(node, payload, note, asWritten);
  });
}

const filled = (text: string, args: Data): string =>
  text.replace(/\{\{args\.([A-Za-z0-9_-]+)\}\}/g, (_all, key: string) => String(args[key]));

/** What the device sends, under the names of the old settings. */
function sent(action: CustomDeviceActionDefinition, definition: CustomDeviceDefinition, args: Data): Data {
  const { request } = action;
  if (request.kind === 'mqtt') {
    const texts = { topic: request.topic, payload: request.payload, responseTopic: request.reply?.topic ?? '' };
    return Object.fromEntries(
      Object.entries(texts).flatMap(([key, text]) => (text === '' ? [] : [[key, filled(text, args)]])),
    );
  }
  const connection = definition.connections.find(({ id }) => id === request.connectionId);
  const http = connection?.kind === 'http' ? connection : null;
  const headers = [...(http?.headers ?? []), ...request.headers].map(({ name, value }) => [
    `headers.${name}`,
    filled(value ?? '', args),
  ]);
  if (http?.login.type === 'bearer') headers.push(['headers.Authorization', `Bearer ${http.login.token}`]);
  return {
    url: `${http?.baseUrl ?? ''}${filled(request.path, args)}`,
    method: filled(request.method, args),
    ...(request.body === '' ? {} : { body: filled(request.body, args) }),
    ...Object.fromEntries(headers),
  };
}

export function runNew(
  flow: { nodes: FlowNode[]; edges: Flow['edges'] },
  devices: readonly { id: string; definition: CustomDeviceDefinition }[],
  start: { node: string; payload: Payload },
  answers: Answers,
): Note[] {
  return run(flow, start, (node, payload, note) => {
    const { type, data, id } = node;
    const { data: answer, fails } = answers[id] ?? {};
    const result = (value: unknown) => ({ [String(data.label)]: { provider: data.provider, data: value ?? null } });
    const base = isRecord(payload) ? payload : {};
    const on = (value: unknown): Continued => {
      if (!fails) return [{ handle: 'output', payload: { ...base, ...result(value) } }];
      if (data.failureBehavior === 'fail-flow') return [];
      const handle = data.failureBehavior === 'failure-output' ? 'failure' : 'output';
      return [{ handle, payload: { ...base, ...result(null), flowError } }];
    };
    if (type === 'processing.device.wait') return on(answer);
    if (type !== 'output.device.control') return stay(node, payload, note, payloadPath);
    if (data.provider === 'companion') return [{ handle: 'output', payload: { ...base, ...result(answer) } }];
    const args = Object.fromEntries(
      Object.entries(data).flatMap(([key, value]) =>
        key.startsWith('arg_') ? [[key.slice(4), render(value, payload)]] : [],
      ),
    );
    const { definition } = devices.find(({ id: deviceId }) => deviceId === data.deviceId) ?? {};
    const action = definition?.actions.find(({ key }) => key === data.action);
    if (!definition || !action) throw new Error(`No action ${String(data.action)}`);
    note(sent(action, definition, args));
    if (!action.waitForAnswer) return [{ handle: 'output', payload: { ...base, ...result(null) } }];
    return on(answer);
  });
}
