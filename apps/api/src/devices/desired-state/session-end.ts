// What still counts of what flows set on devices once a session has ended: nothing may start without a session.
import type { DesiredStateEntry, DeviceSessionEnd } from './desired-state-store.port';
import { endedButOff, offOf } from './state-effects';

export type EntryChange = { id: number } & Partial<
  Pick<DesiredStateEntry, 'effects' | 'onlyOff' | 'refused' | 'delivered'>
>;

/** `entries`: those of the attempt, and the settled ones of the idle resource. */
export function changesAtEnd(
  entries: readonly DesiredStateEntry[],
  attemptId: string,
  { despiteFailure, idleResourceId }: DeviceSessionEnd,
): EntryChange[] {
  const isIdle = idleResourceId !== null;
  // Steps of this end of which nobody knows what they set, such as one whose action was deleted: maybe "off".
  const unknown = entries.filter((entry) => entry.attemptId === attemptId && entry.effects === null);
  const isEnded = (entry: DesiredStateEntry): boolean =>
    isIdle &&
    entry.resourceId === idleResourceId &&
    (despiteFailure ||
      unknown.some(
        (later) =>
          later.id > entry.id &&
          later.provider === entry.provider &&
          later.deviceId === entry.deviceId &&
          later.part === entry.part,
      ));
  return entries.flatMap((entry): EntryChange[] => {
    const { id, effects } = entry;
    if (!entry.refused) return isEnded(entry) ? [{ id, onlyOff: true, effects: effects && endedButOff(effects) }] : [];
    if (entry.attemptId !== attemptId) return [];
    const off = effects && offOf(effects);
    // Others still use the resource: what was set for them must not end for a step nobody knows.
    if (off === null ? !isIdle : off.length === 0) return [];
    return [{ id, refused: false, delivered: false, onlyOff: true, effects: off }];
  });
}
