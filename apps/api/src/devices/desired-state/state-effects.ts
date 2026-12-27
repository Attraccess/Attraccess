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

/**
 * What an action would have set that cannot be called with what the flow gives it. Null when nobody can tell whether it
 * would have switched something off.
 */
export function effectsUnfit(action: DeviceAction, states: readonly DeviceState[]): StateEffect[] | null {
  const mayBeOff = declared(action).some(
    ({ state, argument }) => typeof argument === 'string' && states.find(({ key }) => key === state)?.type !== 'number',
  );
  return mayBeOff ? null : effectsOf(action, {}, states);
}

/** Whether a value of an on/off state means off. A brightness of 0 is no such value. */
const isOff = (value: DeviceValue | null): boolean =>
  value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'off');

const isOn = (value: DeviceValue | null): boolean =>
  value === true || (typeof value === 'string' && value.trim().toLowerCase() === 'on');

/** What is left when nothing may be switched on or set: the rest is ended, so that nothing older counts instead. */
export const endedButOff = (effects: readonly StateEffect[]): StateEffect[] =>
  effects.map((effect) => (isOff(effect.value) ? effect : { ...effect, value: null }));

export const onlyOffOf = (effects: readonly StateEffect[]): StateEffect[] =>
  effects.filter(({ value }) => isOff(value));

/** Whether nothing an entry says counts any more once the others are there. Undone attempts must find the older ones. */
function supersededBy(newer: Pick<DesiredStateEntry, 'part' | 'action' | 'effects' | 'onlyOff'>) {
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
      settled.some((newer) => newer.id > entry.id && supersededBy(newer)(entry)),
  );
}

/** A state that a newer entry ended, such as an opened door: nothing older may set it again. */
export type Ended = { entry: DesiredStateEntry; part: string; state: string };

export type Remembered = { entry: DesiredStateEntry; part: string; state: string; value: DeviceValue };

/** Where each entry stands with the device as it is described now. */
type Outlook = {
  /** The states that are remembered, by the entry that set them last. */
  remembered: Remembered[];
  ended: Ended[];
  /**
   * Entries whose part, action or state the device does not have now. It may only be missing for a moment. Nothing older
   * counts instead of them: the flow wanted something else since.
   */
  gone: DesiredStateEntry[];
  /** Entries that a newer one turned out to replace. */
  outrun: DesiredStateEntry[];
};

/** `description` null: as it was written down. */
export function outlook(entries: readonly DesiredStateEntry[], description: DeviceDescription | null): Outlook {
  const gone: DesiredStateEntry[] = [];
  const current = new Map<string, { entry: DesiredStateEntry; state: string; value: DeviceValue | null }>();
  for (const entry of [...entries].filter(({ refused }) => !refused).sort((a, b) => a.id - b.id)) {
    const effects = description ? effectsNow(entry, description) : (entry.effects ?? []);
    if (effects === null || effects.length === 0) {
      gone.push(entry);
      if (effects === null) endOlder(current, entry);
      continue;
    }
    for (const effect of effects) current.set(JSON.stringify([entry.part, effect.state]), { entry, ...effect });
  }
  const remembered = [...current.values()].flatMap(({ entry, state, value }) =>
    value === null ? [] : [{ entry, part: entry.part, state, value }],
  );
  return {
    remembered: remembered.sort((a, b) => a.entry.id - b.entry.id),
    ended: [...current.values()].flatMap(({ entry, state, value }) =>
      value === null ? [{ entry, part: entry.part, state }] : [],
    ),
    gone,
    outrun: description ? outrunOf(entries, current).filter((entry) => !gone.includes(entry)) : [],
  };
}

/** Ends what older entries set and this one, which cannot be done any more, would have changed. */
function endOlder(
  current: Map<string, { entry: DesiredStateEntry; state: string; value: DeviceValue | null }>,
  entry: DesiredStateEntry,
): void {
  for (const [key, older] of current) {
    if (older.entry.part !== entry.part) continue;
    // What it would have set is not known: what was switched off may stay so, the rest may be what it was to end.
    const isEnded = entry.effects ? entry.effects.some(({ state }) => state === older.state) : !isOff(older.value);
    if (isEnded) current.set(key, { entry, state: older.state, value: null });
  }
}

/** Entries written down without a description that turn out to be replaced; only now is it known what they set. */
function outrunOf(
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

/** What the entry's action sets as it is described now, of what counts; null when it can no longer be done. */
function effectsNow(entry: DesiredStateEntry, description: DeviceDescription): StateEffect[] | null {
  const part = partOf(description, entry.part);
  const action = part?.actions.find(({ key }) => key === entry.action);
  if (!part || !action) return null;
  const effects = valuesSetBy(action, entry.arguments, part.states);
  if (!effects) return null;
  const known = entry.effects && new Map(entry.effects.map(({ state, value }) => [state, value]));
  return (
    effects
      .filter(({ state }) => !known || known.has(state))
      // Written down as ended, such as an opened door: that is never done again, and nothing older counts instead.
      .map((effect) => (known?.get(effect.state) === null ? { ...effect, value: null } : effect))
      .filter(({ value }) => !entry.onlyOff || value === null || isOff(value))
  );
}

/** What Attraccess would do for one entry: an action, for the states the entry still stands for. */
export type RestoreStep = {
  entry: DesiredStateEntry;
  states: Remembered[];
  /** The action of the entry, or another one of the part that sets only what is still wanted. */
  action: string;
  arguments: Record<string, unknown>;
};

export const stepKeyOf = ({ entry, action }: RestoreStep): string => JSON.stringify([entry.id, action]);

/** The actions that put the remembered states back, in the order the flows did them. */
export function restoreSteps(
  { remembered, ended }: Pick<Outlook, 'remembered' | 'ended'>,
  description: DeviceDescription,
  mode: 'restore' | 'off',
): RestoreStep[] {
  const wanted = mode === 'off' ? remembered.filter(({ value }) => isOff(value)) : remembered;
  const byEntry = new Map<number, { entry: DesiredStateEntry; states: Remembered[] }>();
  for (const one of wanted) {
    const known = byEntry.get(one.entry.id);
    if (known) known.states.push(one);
    else byEntry.set(one.entry.id, { entry: one.entry, states: [one] });
  }
  return [...byEntry.values()].flatMap(({ entry, states }): RestoreStep[] => {
    const part = partOf(description, entry.part);
    const own = part?.actions.find(({ key }) => key === entry.action);
    if (!part || !own) return [];
    // Everything the action does counts here, also what the entry no longer stands for: a brightness that also switches
    // the light on must not do so after a flow switched it off, and what may only be switched off switches nothing on.
    const isAllowed = (effects: readonly StateEffect[]) =>
      effects.every(
        ({ state, value }) =>
          !((mode === 'off' || entry.onlyOff) && isOn(value)) &&
          (value === null ||
            (remembered.every(
              (other) => other.part !== entry.part || other.state !== state || isSame(other.value, value),
            ) &&
              ended.every((other) => other.entry === entry || other.part !== entry.part || other.state !== state))),
      );
    if (isAllowed(valuesSetBy(own, entry.arguments, part.states) ?? [])) {
      return [{ entry, states, action: entry.action, arguments: entry.arguments }];
    }
    const others = new Map<string, RestoreStep>();
    for (const one of states) {
      for (const action of part.actions) {
        const given = Object.fromEntries(
          declared(action).flatMap(({ state, argument }) =>
            state === one.state && typeof argument === 'string' ? [[argument, one.value]] : [],
          ),
        );
        const effects = valuesSetBy(action, given, part.states);
        const isFit = effects?.some(({ state, value }) => state === one.state && value === one.value);
        if (!effects || !isFit || !isAllowed(effects)) continue;
        const step = others.get(action.key) ?? { entry, states: [], action: action.key, arguments: given };
        step.states.push(one);
        others.set(action.key, step);
        break;
      }
    }
    return [...others.values()];
  });
}

/** What the action sets when it is called with these arguments; null when it cannot be called with them. */
function valuesSetBy(
  action: DeviceAction,
  given: Readonly<Record<string, unknown>>,
  states: readonly DeviceState[],
): StateEffect[] | null {
  try {
    return effectsOf(action, argumentValues(action, given), states);
  } catch (error) {
    if (error instanceof InvalidArgumentError) return null;
    throw error;
  }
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
