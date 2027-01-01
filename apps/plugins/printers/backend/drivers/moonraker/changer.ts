// The material changers of Klipper: Happy Hare (gates) and AFC (lanes), read from their printer objects.
import { COLOR_PATTERN } from '../../../shared/filament/filaments';
import {
  type FilamentOperation,
  type FilamentProblem,
  type FilamentStep,
  type MaterialSlot,
  sameText,
} from '../contract';
import { asNumber, asObject, asText } from '../shared/values';
import type { ObjectStatus } from './api-types';

export type ChangerKind = 'happy-hare' | 'afc';

/** One slot and what the changer calls it in its commands. */
export interface ChangerSlot {
  slot: MaterialSlot;
  /** The number of a gate or the name of a lane. */
  address: string;
}

export interface Changer {
  kind: ChangerKind;
  slots: ChangerSlot[];
  operation: FilamentOperation | null;
  problem: FilamentProblem | null;
}

/** These changers take no answer: somebody puts it right there, and a paused print is resumed as always. */
const LOOK_AT_IT = {
  en: 'Put it right at the material changer. If a print is paused, resume it afterwards.',
  de: 'Beheben Sie das Problem am Materialwechsler. Ist ein Druck pausiert, setzen Sie ihn danach fort.',
};

/** Far more than any changer has. */
const MAX_SLOTS = 64;
const LANE_OBJECT = /^AFC_(?:stepper|lane) ([A-Za-z0-9_-]{1,40})$/;

export const isChangerObject = (name: string): boolean => name === 'mmu' || name === 'AFC' || LANE_OBJECT.test(name);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** `ff0000` or `#ff0000`; colour names are given as `gate_color_rgb` too. */
function hexColor(value: unknown): string | null {
  const color = `#${(asText(value, 20) ?? '').replace(/^#/, '').slice(0, 6).toLowerCase()}`;
  return COLOR_PATTERN.test(color) ? color : null;
}

function rgbColor(value: unknown): string | null {
  const parts = list(value).map(asNumber);
  if (parts.length !== 3 || parts.some((part) => part === null || part < 0 || part > 1)) return null;
  return `#${parts
    .map((part) =>
      Math.round((part as number) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** What the changer says itself, in the one language it has. */
const said = (value: unknown): FilamentProblem['text'] => {
  const words = asText(value, 200);
  return words ? sameText(words) : null;
};

const grams = (value: unknown): number | null => {
  const weight = asNumber(value);
  return weight !== null && weight > 0 ? Math.round(weight) : null;
};

const HAPPY_HARE_STEPS: Record<string, FilamentStep> = {
  loading: 'loading',
  'loading ext': 'loading',
  unloading: 'unloading',
  'exiting ext': 'unloading',
  'forming tip': 'unloading',
  'cutting tip': 'cutting',
  'cutting filament': 'cutting',
  heating: 'heating',
  purging: 'purging',
  selecting: 'switching',
};

function happyHare(mmu: Record<string, unknown>): Changer {
  const count = Math.min(MAX_SLOTS, Math.max(0, asNumber(mmu['num_gates']) ?? 0));
  const gate = asNumber(mmu['gate']);
  const loadedGate = asText(mmu['filament'])?.toLowerCase() === 'loaded' ? gate : null;
  const at = (key: string, index: number) => list(mmu[key])[index];
  const slots = Array.from({ length: count }, (_, index): ChangerSlot => {
    const status = asNumber(at('gate_status', index)) ?? -1;
    const type = asText(at('gate_material', index), 30);
    const named = asText(at('gate_color', index), 40);
    const color = named ? (hexColor(named) ?? rgbColor(at('gate_color_rgb', index))) : null;
    // -1: not looked at yet. Then what somebody entered tells more than nothing.
    const loaded = status > 0 || (status < 0 && Boolean(type || color)) || loadedGate === index;
    return {
      address: String(index),
      slot: {
        slot: index,
        name: `Gate ${index}`,
        type: loaded ? type : null,
        color: loaded ? color : null,
        loaded,
        active: loadedGate === index,
        remainingGrams: loaded ? grams(at('gate_remaining_weight', index)) : null,
      },
    };
  });
  const action = asText(mmu['action'], 40)?.toLowerCase() ?? 'idle';
  const paused = mmu['is_paused'] === true || mmu['is_locked'] === true;
  const step = HAPPY_HARE_STEPS[action] ?? (action === 'idle' ? null : 'working');
  return {
    kind: 'happy-hare',
    slots,
    operation: step && !paused ? { step, slot: gate !== null && gate >= 0 ? gate : null } : null,
    problem: paused ? { code: 'waiting', text: said(mmu['reason_for_pause']), advice: LOOK_AT_IT, answers: [] } : null,
  };
}

const AFC_STEPS: Record<string, FilamentStep> = {
  loading: 'loading',
  unloading: 'unloading',
  ejecting: 'unloading',
  toolswap: 'switching',
  'tool swap': 'switching',
  tooldock: 'switching',
  toolpickup: 'switching',
  moving: 'working',
  restoring: 'working',
};

function afc(objects: ObjectStatus): Changer {
  const state = objects['AFC'] ?? {};
  const known = new Map(
    Object.entries(objects).flatMap(([name, fields]) => {
      const lane = LANE_OBJECT.exec(name)?.[1];
      return lane ? [[lane, fields] as const] : [];
    }),
  );
  const order = list(state['lanes']).filter((lane): lane is string => typeof lane === 'string' && known.has(lane));
  const names = (order.length ? order : [...known.keys()].sort()).slice(0, MAX_SLOTS);
  const current = asText(state['current_load'], 40);
  const slots = names.map((address, index): ChangerSlot => {
    const lane = known.get(address) ?? {};
    const active = lane['tool_loaded'] === true || current === address;
    const loaded = lane['load'] === true || active;
    return {
      address,
      slot: {
        slot: index,
        name: address,
        type: loaded ? asText(lane['material'], 30) : null,
        color: loaded ? hexColor(lane['color']) : null,
        loaded,
        active,
        remainingGrams: loaded ? grams(lane['weight']) : null,
      },
    };
  });
  const step = AFC_STEPS[asText(state['current_state'], 40)?.toLowerCase() ?? ''];
  const busyLane = asText(state['next_lane'], 40) ?? asText(state['current_lane'], 40) ?? current;
  const failed = state['error_state'] === true;
  const slot = names.indexOf(busyLane ?? '');
  return {
    kind: 'afc',
    slots,
    operation: step && !failed ? { step, slot: slot < 0 ? null : slot } : null,
    problem: failed
      ? {
          code: 'waiting',
          text: said(asObject(state['message'])?.['message']),
          advice: LOOK_AT_IT,
          answers: [],
        }
      : null,
  };
}

/** The changer of the printer; null when it has none. */
export function changerOf(objects: ObjectStatus): Changer | null {
  if (asNumber(objects['mmu']?.['num_gates'])) return happyHare(objects['mmu']);
  if (objects['AFC'] && Object.keys(objects).some((name) => LANE_OBJECT.test(name))) return afc(objects);
  return null;
}

/** Whether the changer prints tool `tool` of the file with the filament of this slot. */
export function isMapped(objects: ObjectStatus, kind: ChangerKind, tool: number, address: string): boolean {
  if (kind === 'happy-hare') return asNumber(list(objects['mmu']?.['ttg_map'])[tool]) === Number(address);
  const lane = objects[`AFC_stepper ${address}`] ?? objects[`AFC_lane ${address}`];
  const map = lane?.['map'];
  return (Array.isArray(map) ? map : [map]).some((name) => asText(name, 10)?.toUpperCase() === `T${tool}`);
}
