// One exposed value: how it reads as a state and how it is written by an action.
import type { DeviceArgument, DeviceState, DeviceText, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { array, finite, record, text, type Json } from '../z2m/json';
import { isEnergyCounter } from './energy';
import type { StateBinding } from './model';
import { booleanOptions, same, valueName } from './names';

export const ACCESS = { published: 1, settable: 2, readable: 4 } as const;
export const accessOf = (expose: Json): number => finite(expose['access']) ?? 0;

export const valuesOf = (expose: Json): string[] =>
  array(expose['values'])
    .filter((value): value is string | number => typeof value === 'string' || typeof value === 'number')
    .slice(0, 200)
    .map((value) => String(value).slice(0, 100));

/** `key` is what the values belong to, when their common ones have names. */
export const choices = (values: readonly string[], key = '') =>
  values.map((value) => ({ value, name: valueName(key, value) }));

type StateShape = Pick<DeviceState, 'type' | 'unit' | 'min' | 'max' | 'options' | 'cumulative'>;

/** The state of a leaf; null for a type that has none. `key` is what it is called without the endpoint. */
export function leafState(
  expose: Json,
  key: string,
): { shape: StateShape; reads?: StateBinding['reads']; decode(raw: unknown): DeviceValue | null } | null {
  switch (expose['type']) {
    case 'binary': {
      const on = expose['value_on'] ?? true;
      const off = expose['value_off'] ?? false;
      return {
        shape: { type: 'boolean', options: booleanOptions(key) },
        reads: { onValue: String(on), offValue: String(off) },
        decode: (raw) => (raw === on ? true : raw === off ? false : null),
      };
    }
    case 'numeric': {
      const unit = text(expose['unit'], 20);
      const min = finite(expose['value_min']);
      const max = finite(expose['value_max']);
      return {
        shape: {
          type: 'number',
          ...(unit ? { unit } : {}),
          ...(min === null ? {} : { min }),
          ...(max === null ? {} : { max }),
          ...(isEnergyCounter(key, text(expose['property'], 100) ?? key, unit) ? { cumulative: true } : {}),
        },
        decode: (raw) => finite(raw),
      };
    }
    case 'enum': {
      const values = valuesOf(expose);
      return {
        shape: { type: 'enum', options: choices(values, key) },
        decode: (raw) => (typeof raw === 'string' || typeof raw === 'number' ? String(raw).slice(0, 100) : null),
      };
    }
    case 'text':
      return { shape: { type: 'text' }, decode: (raw) => (typeof raw === 'string' ? raw.slice(0, 500) : null) };
    default:
      return null;
  }
}

/** The argument that writes a leaf, and what goes on the wire for its value. */
export function leafArgument(
  expose: Json,
  key: string,
  name: DeviceText,
  required: boolean,
): { argument: DeviceArgument; encode(value: DeviceValue): unknown } | null {
  const base = { key, name, required };
  switch (expose['type']) {
    case 'binary': {
      const on = expose['value_on'] ?? true;
      const off = expose['value_off'] ?? false;
      return { argument: { ...base, type: 'boolean' }, encode: (value) => (value === true ? on : off) };
    }
    case 'numeric': {
      const min = finite(expose['value_min']);
      const max = finite(expose['value_max']);
      const step = finite(expose['value_step']);
      const unit = text(expose['unit'], 20);
      return {
        argument: {
          ...base,
          type: 'number',
          ...(min === null ? {} : { min }),
          ...(max === null ? {} : { max }),
          ...(step === null ? {} : { step }),
          ...(unit ? { unit } : {}),
        },
        encode: (value) => value,
      };
    }
    case 'enum': {
      const values = valuesOf(expose);
      if (!values.length) return null;
      const raw = array(expose['values']);
      return {
        argument: { ...base, type: 'choice', options: choices(values, key) },
        // The device's own value: a number stays a number.
        encode: (value) => raw.find((entry) => String(entry) === value) ?? value,
      };
    }
    case 'text':
      return { argument: { ...base, type: 'text' }, encode: (value) => value };
    default:
      return null;
  }
}

/** The writable leaf fields of a composite, as arguments of one action. */
export function compositeArguments(expose: Json) {
  return array(expose['features']).flatMap((value) => {
    const feature = record(value);
    const property = text(feature?.['property'], 100);
    if (!feature || !property || !(accessOf(feature) & ACCESS.settable)) return [];
    const written = leafArgument(feature, property, same(text(feature['label'], 100) ?? property), false);
    return written ? [{ property, ...written }] : [];
  });
}
