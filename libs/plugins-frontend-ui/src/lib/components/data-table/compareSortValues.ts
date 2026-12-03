// Comparison of client-side sort values: locale-aware and numeric strings, numbers, dates, booleans; empty last
// FEATURE: client tables sort like people expect, in every language
import type { DataTableSortValue } from './types';

const collators = new Map<string, Intl.Collator>();

function collator(locale: string | undefined) {
  const key = locale ?? '';
  let found = collators.get(key);
  if (!found) {
    found = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    collators.set(key, found);
  }
  return found;
}

export function isEmptySortValue(value: DataTableSortValue): value is null | undefined | '' {
  return value === null || value === undefined || value === '' || (value instanceof Date && isNaN(value.getTime()));
}

function toComparable(value: Exclude<DataTableSortValue, null | undefined>): string | number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

/** Ascending comparison of two non-empty values; strings against numbers compare as strings. */
export function compareNonEmpty(
  a: Exclude<DataTableSortValue, null | undefined>,
  b: Exclude<DataTableSortValue, null | undefined>,
  locale?: string,
): number {
  const left = toComparable(a);
  const right = toComparable(b);
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return collator(locale).compare(String(left), String(right));
}
