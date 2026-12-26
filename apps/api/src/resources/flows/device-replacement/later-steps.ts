// What later steps of a flow read from a device node, where the other device puts something else.
import { isCustomDeviceProvider } from '@attraccess/application-models';
import { deviceNodeKindOf } from '../../../devices/flow/device-node-kind';
import { partOf } from '../../../devices/model/device-model';
import {
  actionKeyOf,
  eventKeyOf,
  labelOf,
  partKeysOf,
  waitForOf,
  type Config,
} from '../../../devices/model/node-config';
import { dataReadsOf } from './data-reads';
import { ALL_READ, MESSAGE_DATA, resultRead, type NamedConflict } from './flow-conflicts';
import type { Replacement } from './convert-node';
import type { MatchKind } from './matches';

export interface MovedNode {
  id: string;
  type: string;
  before: Config;
  /** Null when the node cannot move. */
  after: Config | null;
}

/** Which kind of thing of the device a saved node names, and by which key. */
export function namedBy(type: string, data: Config): { kind: MatchKind; key: string } | null {
  const kind = deviceNodeKindOf(type);
  if (!kind || kind === 'health') return null;
  const isEvent = kind === 'event' || (kind === 'wait' && waitForOf(data) === 'event');
  const state = typeof data.state === 'string' ? data.state : null;
  const key = kind === 'control' ? actionKeyOf(data) : isEvent ? eventKeyOf(data) : state;
  if (!key) return null;
  return { kind: kind === 'control' ? 'actions' : isEvent ? 'events' : 'states', key };
}

/** The fields of a node's result that repeat its settings. */
const SETTINGS = ['provider', 'deviceId', 'part', 'event', 'state', 'action'] as const;

/** An MQTT action without a reply only says "sent"; the other device may confirm it. */
function confirmsMore({ before, after }: MovedNode, { from, to }: Replacement): boolean {
  if (!after) return false;
  const confirms = ({ description }: Replacement['from' | 'to'], data: Config) =>
    partKeysOf(data).some((part) =>
      partOf(description, part)?.actions.some(({ key, confirms: does }) => key === actionKeyOf(data) && does),
    );
  return !confirms(from, before) && confirms(to, after);
}

function otherFields(node: MovedNode, replacement: Replacement): string[] {
  const { type, before, after } = node;
  const { from, to } = replacement;
  const leavesMqtt = isCustomDeviceProvider(from.device.provider) && !isCustomDeviceProvider(to.device.provider);
  const named = namedBy(type, before);
  return [
    // The message of an event or the reply to an action: a device of a plugin puts something else there.
    ...(leavesMqtt && named && named.kind !== 'states' ? ['data'] : []),
    ...SETTINGS.filter((field) => after && before[field] !== after[field]),
    ...(named?.kind === 'actions' && confirmsMore(node, replacement) ? ['outcome'] : []),
  ];
}

export interface Canvas {
  nodes: readonly { id: string; type: string; data?: unknown }[];
  edges: readonly { source: string; target: string }[];
}

/**
 * The nodes the result of one reaches. In a loop it can reach the node itself. It ends at another device step with the
 * same label, which puts its own result there in any case.
 */
function after(id: string, label: string, { nodes, edges }: Canvas): Set<string> {
  const writes = new Set(
    nodes
      .filter(({ type, data }) => deviceNodeKindOf(type) !== null && labelOf((data ?? {}) as Config) === label)
      .map((node) => node.id),
  );
  const found = new Set<string>();
  const open = [id];
  for (let at = open.pop(); at !== undefined; at = open.pop())
    for (const { source, target } of edges)
      if (source === at && !found.has(target)) {
        found.add(target);
        if (!writes.has(target)) open.push(target);
      }
  return found;
}

/** What stands in the way in the nodes after a moved one, which may read its result. */
export function laterStepConflicts(
  moved: readonly MovedNode[],
  canvas: Canvas,
  replacement: Replacement,
): NamedConflict[] {
  const reads = new Map(canvas.nodes.map(({ id, type, data }) => [id, dataReadsOf(type, data)]));
  const found = new Map<string, NamedConflict>();
  for (const node of moved) {
    const label = labelOf(node.before);
    if (!label) continue;
    const later = [...after(node.id, label, canvas)].flatMap((id) => reads.get(id) ?? []);
    const others = otherFields(node, replacement);
    for (const { name, field } of later) {
      // The whole data holds the result as well, and the whole result every field of it.
      if (name !== null && name !== label) continue;
      const read = field === null ? label : `${label}.${field}`;
      if (name === null) found.set('this', ALL_READ);
      else if (field === 'data' && others.includes(field)) found.set('data', MESSAGE_DATA);
      else if (field === null || others.includes(field)) found.set(read, resultRead(read));
    }
  }
  return [...found.values()];
}
