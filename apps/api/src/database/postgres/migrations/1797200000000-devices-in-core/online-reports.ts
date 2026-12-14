// Finds the MQTT triggers that hear a device say whether it is online. Zigbee2MQTT, Tasmota and Shelly have a topic for
// that, with words of their own. The device takes it over as its online report, and a flow that only sets the health of
// a resource from it starts at the health of the device. Everything that is not certain stays a message.
import { get } from 'lodash-es';
import { isPublishTopic } from '../../../../mqtt/topic-filter';
import { HTTP_SEND, MQTT_SEND, MQTT_TRIGGER, MQTT_WAIT, nodeKey, type Data, type Flow, type FlowNode } from './flows';
import { fieldsOf, HEALTH_SET, IF } from './node-fields';
import { BrokenTemplateError } from './template';
import { findDataUses } from './template-uses';

export interface OnlineReport {
  serverId: number;
  topic: string;
  /** Where the word is in the message; null: the message is the word. */
  path: string | null;
  online: string;
  offline: string;
}

export interface FoundReport {
  report: OnlineReport;
  /** The comparisons as they read the health of the device; null when the flow needs the messages themselves. */
  comparisons: ReadonlyMap<string, Data> | null;
}

type Format = Pick<OnlineReport, 'path' | 'online' | 'offline'>;
type Topics = ReadonlyMap<number, readonly string[]>;

/** The result of the health trigger; nothing else is in the data of such a flow. */
export const HEALTH_LABEL = 'device';

const ZIGBEE: readonly Format[] = [
  { path: 'state', online: 'online', offline: 'offline' },
  // Before Zigbee2MQTT 2, unless it was switched to JSON.
  { path: null, online: 'online', offline: 'offline' },
];
const TASMOTA: readonly Format[] = [{ path: null, online: 'Online', offline: 'Offline' }];
const SHELLY: readonly Format[] = [{ path: null, online: 'true', offline: 'false' }];

/** `certain`: the topic alone says how the messages look, unless a flow expects something else. */
type Family = { formats: readonly Format[]; certain: boolean };

const isMqtt = ({ type }: FlowNode): boolean => type === MQTT_SEND || type === MQTT_TRIGGER || type === MQTT_WAIT;

/** Whether some node uses a topic of the same device that only this kind of device has. */
const hasOther = (topics: readonly string[], device: string, rest: RegExp): boolean =>
  topics.some((topic) => topic.startsWith(`${device}/`) && rest.test(topic.slice(device.length + 1)));

function familyOf(topic: string, topics: readonly string[]): Family | null {
  const parts = topic.split('/');
  const last = parts.pop();
  const device = parts.join('/');
  if (last === 'availability' && parts.length >= 2) {
    const known = /^zigbee2mqtt/i.test(topic) || hasOther(topics, device, /^(set|get)(\/|$)/);
    return known ? { formats: ZIGBEE, certain: false } : null;
  }
  if (last === 'LWT') return parts.includes('tele') ? { formats: TASMOTA, certain: true } : null;
  if (last !== 'online' || device === '') return null;
  // The prefix can be any name; the topics below it cannot.
  const known =
    /^(shellies\/|shelly)/i.test(topic) || hasOther(topics, device, /^(rpc|events\/rpc|(command|status)\/[a-z]+:\d+)$/);
  return known ? { formats: SHELLY, certain: true } : null;
}

const parsed = (word: string): unknown => (word === 'true' ? true : word === 'false' ? false : word);

/** What a comparison says to a message with this word, as the nodes of the old version decided it. */
function answer({ data }: FlowNode, { topic, serverId }: OnlineReport, format: Format, word: string): boolean | null {
  if (data.comparisonValueIsPath || (data.comparisonOperator !== '=' && data.comparisonOperator !== '!=')) return null;
  const payload = format.path === null ? parsed(word) : { [format.path]: word };
  const value = get({ topic, serverId, payload }, String(data.path), '');
  return (String(value) === String(data.comparisonValue)) === (data.comparisonOperator === '=');
}

/** The comparison for the health of the device; null when it does not tell online from offline. */
function comparison(node: FlowNode, report: OnlineReport, format: Format): Data | null {
  const [online, offline] = [format.online, format.offline].map((word) => answer(node, report, format, word));
  if (online === null || offline === null || online === offline) return null;
  return {
    ...node.data,
    path: `${HEALTH_LABEL}.health`,
    comparisonOperator: '=',
    comparisonValue: online ? 'reachable' : 'unreachable',
  };
}

/** Whether the texts of a node need nothing of the message. */
function readsNothing(node: FlowNode): boolean {
  try {
    return fieldsOf(node)
      .flatMap(({ value }) => findDataUses(value))
      .every(({ name, dynamic }) => !dynamic && (name === 'resource' || name === 'variables'));
  } catch (error) {
    if (error instanceof BrokenTemplateError) return false;
    throw error;
  }
}

/** Every node behind a trigger; null when a run can also get to one of them from elsewhere. */
function following({ nodes, edges }: Flow, trigger: FlowNode): FlowNode[] | null {
  const found = new Set([trigger.id]);
  for (const id of found) for (const { source, target } of edges) if (source === id) found.add(target);
  if (edges.some(({ source, target }) => found.has(target) && !found.has(source))) return null;
  return nodes.filter(({ id }) => id !== trigger.id && found.has(id));
}

/** Comparisons nobody has connected yet, next to a trigger that is not connected either. */
function unconnected({ nodes, edges }: Flow, trigger: FlowNode): FlowNode[] {
  if (nodes.filter(({ type }) => type === MQTT_TRIGGER).length > 1) return [];
  if (edges.some(({ source }) => source === trigger.id)) return [];
  return nodes.filter(({ id, type }) => type === IF && !edges.some(({ target }) => target === id));
}

type Candidate = { key: string; report: OnlineReport; family: Family; behind: FlowNode[] | null; loose: FlowNode[] };

const told = ({ behind, loose, report }: Candidate, format: Format): boolean =>
  [...(behind ?? []), ...loose].some((node) => node.type === IF && comparison(node, report, format) !== null);

/** The comparisons of a flow that does nothing but set the health of a resource; null for any other flow. */
function comparisonsOf({ behind, loose, report }: Candidate, format: Format): Map<string, Data> | null {
  if (behind === null) return null;
  const changed = new Map<string, Data>();
  for (const node of behind) {
    // Nodes that send or count something would do it at other times than before.
    if (node.type === HEALTH_SET && readsNothing(node)) continue;
    const data = node.type === IF ? comparison(node, report, format) : null;
    if (data === null) return null;
    changed.set(node.id, data);
  }
  for (const node of loose) {
    const data = comparison(node, report, format);
    if (data) changed.set(node.id, data);
  }
  return changed;
}

/** The topics of every MQTT server that any node uses. */
function topicsOf(flows: readonly Flow[]): Topics {
  const topics = new Map<number, string[]>();
  for (const { data } of flows.flatMap(({ nodes }) => nodes.filter(isMqtt))) {
    if (typeof data.serverId !== 'number' || typeof data.topic !== 'string') continue;
    topics.set(data.serverId, [...(topics.get(data.serverId) ?? []), data.topic]);
  }
  return topics;
}

function candidateOf(flow: Flow, node: FlowNode, topics: Topics): Candidate[] {
  const { serverId, topic } = node.data;
  if (node.type !== MQTT_TRIGGER || typeof serverId !== 'number' || typeof topic !== 'string') return [];
  const family = isPublishTopic(topic) ? familyOf(topic, topics.get(serverId) ?? []) : null;
  if (!family) return [];
  const report = { serverId, topic, ...family.formats[0] };
  const [behind, loose] = [following(flow, node), unconnected(flow, node)];
  return [{ key: nodeKey(flow.id, node.id), report, family, behind, loose }];
}

/** Where one Zigbee2MQTT has its devices. A base topic of its own can be deeper than the first level. */
function bridgeOf({ report: { serverId, topic } }: Candidate): string {
  const parts = topic.split('/');
  return `${serverId} ${/^zigbee2mqtt/i.test(topic) ? parts[0] : parts.slice(0, -2).join('/')}`;
}

/** Whether a comparison looks at the message. */
const looksAtMessage = ({ behind, loose }: Candidate): boolean =>
  [...(behind ?? []), ...loose].some(({ type, data }) => type === IF && /^payload(\W|$)/.test(String(data.path)));

/** How the messages of a topic look, the same for every flow that hears it; null when that is not certain. */
function formatOf(candidate: Candidate, candidates: readonly Candidate[]): Format | null {
  const { formats, certain } = candidate.family;
  const shownBy = (some: readonly Candidate[]) => formats.filter((format) => some.some((one) => told(one, format)));
  const { serverId, topic } = candidate.report;
  const same = candidates.filter(({ report }) => report.serverId === serverId && report.topic === topic);
  const shown = shownBy(same);
  if (shown.length > 0) return shown.length === 1 ? shown[0] : null;
  // Flows that expect other words know the device better.
  if (same.some(looksAtMessage)) return null;
  if (certain) return formats[0];
  // All devices of one Zigbee2MQTT send the same kind of message.
  const others = shownBy(candidates.filter((other) => bridgeOf(other) === bridgeOf(candidate)));
  return others.length === 1 ? others[0] : null;
}

/** The online reports by the key of the trigger that hears them. */
export function findOnlineReports(
  flows: readonly Flow[],
  servers: ReadonlySet<number>,
): ReadonlyMap<string, FoundReport> {
  const topics = topicsOf(flows);
  const candidates = flows
    .flatMap((flow) => flow.nodes.flatMap((node) => candidateOf(flow, node, topics)))
    .filter(({ report }) => servers.has(report.serverId));
  return new Map(
    candidates.flatMap((candidate) => {
      const format = formatOf(candidate, candidates);
      if (!format) return [];
      const report = { ...candidate.report, ...format };
      return [[candidate.key, { report, comparisons: comparisonsOf(candidate, format) }] as const];
    }),
  );
}

/** Whether the nodes use anything else of the device that the topic belongs to. */
function usesDeviceOf(nodes: readonly FlowNode[], { topic }: OnlineReport): boolean {
  // Tasmota has its kind of topic first: `tele/plug/LWT` and `cmnd/plug/POWER`.
  const parts = topic.split('/').slice(0, -1);
  const device = parts.filter((part) => part !== 'tele').join('/');
  return nodes.some((node) => {
    const other = String(node.data.topic);
    return isMqtt(node) && other !== topic && `/${other}/`.includes(`/${device}/`);
  });
}

/**
 * The report of the device that does what these nodes do; null when none of them is certainly its own. A device with
 * another MQTT server has none: the one that still answers would hide that the device went offline.
 */
export function ownReport(nodes: readonly FlowNode[], reports: readonly OnlineReport[]): OnlineReport | null {
  const fitting = reports.filter(({ serverId }) =>
    nodes.every((node) => !isMqtt(node) || node.data.serverId === serverId),
  );
  const used = fitting.find((report) => usesDeviceOf(nodes, report));
  if (used) return used;
  const topics = new Set(reports.map(({ topic }) => topic));
  const others = nodes.some(
    (node) => node.type === HTTP_SEND || (isMqtt(node) && !topics.has(String(node.data.topic))),
  );
  return others ? null : (fitting[0] ?? null);
}
