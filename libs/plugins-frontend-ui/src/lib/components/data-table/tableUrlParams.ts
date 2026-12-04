// Reading and writing a table's sort, search and page in URL search params, with an optional per-table prefix
// FEATURE: a table's view survives reloads, back/forward and shared links
import type { DataTableSort, DataTableStateOptions } from './types';

export interface TableUrlKeys {
  sort: string;
  query: string;
  page: string;
}

export function tableUrlKeys(prefix?: string): TableUrlKeys {
  const key = (name: string) => (prefix ? `${prefix}.${name}` : name);
  return { sort: key('sort'), query: key('q'), page: key('page') };
}

export function serializeSort(sort: DataTableSort): string {
  return `${sort.column}:${sort.direction === 'descending' ? 'desc' : 'asc'}`;
}

/** `column:asc|desc`; anything else, or a column outside `sortableColumns`, gives the default. */
export function parseSort(
  value: string | null,
  { defaultSort, sortableColumns }: DataTableStateOptions,
): DataTableSort | undefined {
  const match = value ? /^(.+):(asc|desc)$/.exec(value) : null;
  if (!match) return defaultSort;
  const [, column, direction] = match;
  if (sortableColumns && !sortableColumns.includes(column)) return defaultSort;
  return { column, direction: direction === 'desc' ? 'descending' : 'ascending' };
}

/** A positive integer; anything else is page 1. */
export function parsePage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return page >= 1 && Number.isSafeInteger(page) ? page : 1;
}

export function isSameSort(a: DataTableSort | undefined, b: DataTableSort | undefined) {
  return a?.column === b?.column && a?.direction === b?.direction;
}
