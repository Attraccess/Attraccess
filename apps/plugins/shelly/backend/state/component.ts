// What a Shelly consists of, as Attraccess stores and describes it: its components, each with the values, actions and
// events it really reported. Only keys are stored; their names stand in ./texts.ts.

import type { ReadValue } from './convert';

export const STATE_KEYS = [
  'on',
  'state',
  'position',
  'brightness',
  'power',
  'energy',
  'voltage',
  'current',
  'temperature',
] as const;
export type StateKey = (typeof STATE_KEYS)[number];

export const ACTION_KEYS = ['on', 'off', 'toggle', 'brightness', 'open', 'close', 'stop', 'position'] as const;
export type ActionKey = (typeof ACTION_KEYS)[number];

export const EVENT_KEYS = ['short', 'double', 'triple', 'long'] as const;
export type EventKey = (typeof EVENT_KEYS)[number];

export interface ComponentRef {
  kind: string;
  id: number;
}

export interface ShellyComponent extends ComponentRef {
  states: StateKey[];
  actions: ActionKey[];
  events: EventKey[];
}

export type ComponentValues = Partial<Record<StateKey, ReadValue>>;

/** A component in a status: what it can do, and what its states are. */
export interface ComponentReading extends ComponentRef, Pick<ShellyComponent, 'actions' | 'events'> {
  values: ComponentValues;
}

/** Saved flow nodes name a part by this: the same for a Gen1 relay and a later switch. */
export const componentKey = ({ kind, id }: ComponentRef): string => `${kind}:${id}`;

const strings = <T extends string>(value: unknown, known: readonly T[]): T[] =>
  Array.isArray(value) ? known.filter((key) => value.includes(key)) : [];

/** The stored components; keys this version does not know are left out. */
export function parseComponents(json: string | null): ShellyComponent[] {
  if (json === null) return [];
  let stored: unknown;
  try {
    stored = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry) => {
    const { kind, id, states, actions, events } = (entry ?? {}) as Record<string, unknown>;
    if (typeof kind !== 'string' || typeof id !== 'number') return [];
    return [
      {
        kind,
        id,
        states: strings(states, STATE_KEYS),
        actions: strings(actions, ACTION_KEYS),
        events: strings(events, EVENT_KEYS),
      },
    ];
  });
}
