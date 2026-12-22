import type { Property } from './property-input/index';

type Entry = [name: string, property: Property<unknown>];

const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

/** Whether a setting holds something other than its default; an empty one without a default holds nothing. */
export function differsFromDefault(property: Property<unknown>, value: unknown): boolean {
  if (value === undefined) return false;
  if (property.default === undefined) return !isEmpty(value) && !(Array.isArray(value) && value.length === 0);
  return JSON.stringify(value) !== JSON.stringify(property.default);
}

/** The node's settings, the main ones apart from the advanced ones (`advanced: true`), each in schema order. */
export function splitAdvanced(entries: readonly Entry[]): { main: Entry[]; advanced: Entry[] } {
  return {
    main: entries.filter(([, property]) => property.advanced !== true),
    advanced: entries.filter(([, property]) => property.advanced === true),
  };
}

/** Whether "Advanced" opens by itself: one of its settings was changed from its default. */
export function hasChangedAdvancedSetting(advanced: readonly Entry[], data: Record<string, unknown>): boolean {
  return advanced.some(([name, property]) => differsFromDefault(property, data[name]));
}

/** The settings a value in the data reaching the node replaces (`overrideWithInput`), with that value's path. */
export function inputOverrides(entries: readonly Entry[]): Array<{ name: string; path: string }> {
  return entries.flatMap(([name, property]) =>
    typeof property.overrideWithInput === 'string' && property.overrideWithInput !== ''
      ? [{ name, path: property.overrideWithInput }]
      : [],
  );
}
