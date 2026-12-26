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
import { MESSAGE_DATA, resultRead, type NamedConflict } from './flow-conflicts';
import type { Replacement } from './convert-node';
import type { MatchKind } from './matches';

export interface MovedNode {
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

/** `all`: the settings of every node of the flow, in which another step may read the result of a moved one. */
export function laterStepConflicts(
  moved: readonly MovedNode[],
  all: readonly unknown[],
  replacement: Replacement,
): NamedConflict[] {
  const text = JSON.stringify(all);
  const found = new Map<string, NamedConflict>();
  for (const node of moved) {
    const label = labelOf(node.before);
    if (!label) continue;
    for (const field of otherFields(node, replacement)) {
      // Labels are letters, digits, `-` and `_` only.
      if (!new RegExp(`(?<![A-Za-z0-9_-])${label}\\.${field}(?![A-Za-z0-9_-])`).test(text)) continue;
      if (field === 'data') found.set('data', MESSAGE_DATA);
      else found.set(`${label}.${field}`, resultRead(`${label}.${field}`));
    }
  }
  return [...found.values()];
}
