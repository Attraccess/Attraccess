// Pushes of a button on an input. Gen2 and later tell each one in a `NotifyEvent`; Gen1 counts them and keeps the last
// one for a few seconds, so a poll can find that something happened, but only the last push of several.
import { componentKey, type EventKey } from './component';
import { isRecord, list, record } from './convert';

export interface ButtonEvent {
  part: string;
  event: EventKey;
  /** As the device calls it. */
  reported: string;
}

const GEN2_PUSHES = new Map<unknown, EventKey>([
  ['single_push', 'short'],
  ['double_push', 'double'],
  ['triple_push', 'triple'],
  ['long_push', 'long'],
]);

/** The pushes in the parameters of a `NotifyEvent`; press and release alone (`btn_down`, `btn_up`) are none. */
export function notifiedEvents(params: unknown): ButtonEvent[] {
  return list(record(params).events).flatMap((entry) => {
    const { component, event } = record(entry);
    const push = GEN2_PUSHES.get(event);
    return push && typeof component === 'string' ? [{ part: component, event: push, reported: String(event) }] : [];
  });
}

const GEN1_PUSHES = new Map<unknown, EventKey>([
  ['S', 'short'],
  ['SS', 'double'],
  ['SSS', 'triple'],
  ['L', 'long'],
]);
const COUNTER_SIZE = 65_536;

/** Whether the counter went on. It starts over after 65535; one that went back belongs to a device that restarted. */
function countedOn(before: unknown, after: unknown): boolean {
  if (typeof before !== 'number' || typeof after !== 'number') return false;
  const steps = (after - before + COUNTER_SIZE) % COUNTER_SIZE;
  return steps > 0 && steps < COUNTER_SIZE / 2;
}

/** The pushes between two `/status` answers of a Gen1 device, at most one per input. */
export function countedEvents(before: unknown, after: unknown): ButtonEvent[] {
  const previous = list(record(before).inputs);
  return list(record(after).inputs).flatMap((entry, id) => {
    if (!isRecord(entry) || !countedOn(record(previous[id]).event_cnt, entry.event_cnt)) return [];
    const push = GEN1_PUSHES.get(entry.event);
    return push ? [{ part: componentKey({ kind: 'input', id }), event: push, reported: String(entry.event) }] : [];
  });
}
