// What an action leaves behind on a device, as its provider declares it, and which remembered actions still count.
import type { DeviceAction, DeviceDescription, DeviceState, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { argumentValues, InvalidArgumentError } from '../model/arguments';
import { partOf } from '../model/device-model';
import type { DesiredStateEntry, StateEffect } from './desired-state-store.port';

const isValue = (value: unknown): value is DeviceValue => ['string', 'number', 'boolean'].includes(typeof value);

/** What the action declares to set, as far as it can be used: a plugin may get this wrong, and is then not restored. */
const declared = (action: DeviceAction): { state: string; value?: unknown; argument?: unknown }[] =>
  (Array.isArray(action.sets) ? action.sets : []).filter(
    (effect: unknown): effect is { state: string } =>
      typeof effect === 'object' && effect !== null && typeof (effect as { state?: unknown }).state === 'string',
  );

/** The action can be remembered and done again later. */
export const isRestorable = (action: DeviceAction): boolean => declared(action).length > 0;

/** The states an action sets when it is called with these arguments. */
export function effectsOf(
  action: DeviceAction,
  given: Readonly<Record<string, DeviceValue>>,
  states: readonly DeviceState[] = [],
): StateEffect[] {
  const isSwitch = (key: string) => states.some((state) => state.key === key && state.type === 'boolean');
  return declared(action).flatMap(({ state, value: fixed, argument }): StateEffect[] => {
    if (typeof argument !== 'string') {
      if (fixed === null) return [{ state, value: null }];
      return isValue(fixed) ? [{ state, value: fixed }] : [];
    }
    const value = given[argument];
    if (!isValue(value)) return [];
    return [{ state, value: typeof value === 'number' && isSwitch(state) ? value !== 0 : value }];
  });
}

/** Whether a value of an on/off state means off. A brightness of 0 is no such value. */
export const isOff = (value: DeviceValue | null): boolean =>
  value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'off');

export const onlyOffOf = (effects: readonly StateEffect[]): StateEffect[] =>
  effects.filter(({ value }) => isOff(value));

/** Whether nothing an entry says counts any more once the others are there. Undone attempts must find the older ones. */
export function replacedBy(newer: Pick<DesiredStateEntry, 'part' | 'action' | 'effects' | 'onlyOff'>) {
  const states = new Set(newer.effects?.map(({ state }) => state));
  return (entry: DesiredStateEntry): boolean => {
    if (entry.part !== newer.part) return false;
    // Without a description only the same action is known to set the same states.
    if (newer.effects === null || entry.effects === null)
      return (
        newer.effects === null &&
        entry.effects === null &&
        entry.action === newer.action &&
        entry.onlyOff === newer.onlyOff
      );
    return entry.effects.every(({ state }) => states.has(state));
  };
}

/** The entries nothing depends on any more: replaced by a settled newer one, or refused in a session change that is over. */
export function outdated(entries: readonly DesiredStateEntry[]): DesiredStateEntry[] {
  const settled = entries.filter(({ attemptId, refused }) => attemptId === null && !refused);
  return entries.filter(
    (entry) =>
      (entry.refused && entry.attemptId === null) ||
      settled.some((newer) => newer.id > entry.id && replacedBy(newer)(entry)),
  );
}

export type Remembered = { entry: DesiredStateEntry; part: string; state: string; value: DeviceValue };

/** Where each entry stands with the device as it is described now. */
export type Outlook = {
  /** The states that are remembered, by the entry that set them last. */
  remembered: Remembered[];
  /** Entries that can never count again: their part, action or state is gone, or a newer one replaced them. */
  gone: DesiredStateEntry[];
};

/** `description` null: as it was written down. */
export function outlook(entries: readonly DesiredStateEntry[], description: DeviceDescription | null): Outlook {
  const gone: DesiredStateEntry[] = [];
  const current = new Map<string, { entry: DesiredStateEntry; state: string; value: DeviceValue | null }>();
  for (const entry of [...entries].filter(({ refused }) => !refused).sort((a, b) => a.id - b.id)) {
    const effects = description ? effectsNow(entry, description) : (entry.effects ?? []);
    if (effects === null) {
      gone.push(entry);
      continue;
    }
    for (const effect of effects) current.set(JSON.stringify([entry.part, effect.state]), { entry, ...effect });
  }
  const remembered = [...current.values()].flatMap(({ entry, state, value }) =>
    value === null ? [] : [{ entry, part: entry.part, state, value }],
  );
  if (description) gone.push(...outrun(entries, current));
  return { remembered: remembered.sort((a, b) => a.entry.id - b.entry.id), gone };
}

/** Entries written down without a description that turn out to be replaced; only now is it known what they set. */
function outrun(
  entries: readonly DesiredStateEntry[],
  current: ReadonlyMap<string, { entry: DesiredStateEntry }>,
): DesiredStateEntry[] {
  const counting = new Set([...current.values()].map(({ entry }) => entry));
  return entries.filter(
    (entry) =>
      entry.effects === null &&
      entry.attemptId === null &&
      !counting.has(entry) &&
      // A newer one that may still be undone keeps the older ones.
      !entries.some((other) => other.part === entry.part && other.attemptId !== null),
  );
}

/** What the entry's action sets as it is described now; null when it can no longer be done. */
export function effectsNow(entry: DesiredStateEntry, description: DeviceDescription): StateEffect[] | null {
  const part = partOf(description, entry.part);
  const action = part?.actions.find(({ key }) => key === entry.action);
  if (!part || !action) return null;
  try {
    const effects = effectsOf(action, argumentValues(action, entry.arguments), part.states);
    const known = entry.effects && new Set(entry.effects.map(({ state }) => state));
    const kept = (entry.onlyOff ? onlyOffOf(effects) : effects).filter(({ state }) => !known || known.has(state));
    return kept.length > 0 ? kept : null;
  } catch (error) {
    if (error instanceof InvalidArgumentError) return null;
    throw error;
  }
}

/** What Attraccess would do for one entry: repeat its action, for the states it still stands for. */
export type RestoreStep = { entry: DesiredStateEntry; states: Remembered[] };

/** The actions that put the remembered states back, in the order the flows did them. */
export function restoreSteps(
  remembered: readonly Remembered[],
  description: DeviceDescription,
  mode: 'restore' | 'off',
): RestoreStep[] {
  const wanted = mode === 'off' ? remembered.filter(({ value }) => isOff(value)) : remembered;
  const steps = new Map<number, RestoreStep>();
  for (const one of wanted) {
    const step = steps.get(one.entry.id) ?? { entry: one.entry, states: [] };
    step.states.push(one);
    steps.set(one.entry.id, step);
  }
  // A brightness that also switches the light on must not do so after a flow switched it off.
  const contradicts = ({ entry }: RestoreStep) =>
    (effectsNow(entry, description) ?? []).some(({ state, value }) =>
      remembered.some(
        (other) => other.part === entry.part && other.state === state && value !== null && !isSame(other.value, value),
      ),
    );
  return [...steps.values()].filter((step) => !contradicts(step));
}

/** Whether the device already is as remembered. A number may differ by one step or 1 % of its range. */
export function isSame(wanted: DeviceValue, found: DeviceValue | null, state: DeviceState | null = null): boolean {
  if (typeof wanted === 'number' && typeof found === 'number') {
    const range = state?.min !== undefined && state.max !== undefined ? state.max - state.min : 0;
    return Math.abs(wanted - found) <= Math.max(range / 100, 1e-9);
  }
  if (typeof wanted === 'string' && typeof found === 'string') return wanted.toLowerCase() === found.toLowerCase();
  return wanted === found;
}
