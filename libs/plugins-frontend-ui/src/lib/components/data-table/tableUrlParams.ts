// Reading and writing a table's sort, search and page in URL search params, with an optional per-table prefix
// FEATURE: a table's view survives reloads, back/forward and shared links
import type { DataTableFilterSpec, DataTableFilterValueSpec, DataTableSort, DataTableStateOptions } from './types';

export interface TableUrlKeys {
  sort: string;
  query: string;
  page: string;
}

export function tableUrlKeys(prefix?: string): TableUrlKeys {
  const key = (name: string) => (prefix ? `${prefix}.${name}` : name);
  return { sort: key('sort'), query: key('q'), page: key('page') };
}

/** The URL param of a dropdown filter: its `urlKey`, else `<prefix>.<id>`, else `id`. */
export function filterUrlKey(filter: DataTableFilterValueSpec, prefix?: string): string {
  return filter.urlKey ?? (prefix ? `${prefix}.${filter.id}` : filter.id);
}

/**
 * A dropdown filter's value from its URL param: the default when the param is missing or empty, and also when the
 * filter lists its `options` and the value is not one of them.
 */
export function readFilterValue(filter: DataTableFilterValueSpec, raw: string | null): string {
  if (!raw) return filter.defaultValue;
  const options = 'options' in filter ? (filter as { options?: readonly { value: string }[] }).options : undefined;
  if (options && !options.some((option) => option.value === raw)) return filter.defaultValue;
  return raw;
}

/** Whether the filter's value shows more rows than its default (`expandingValues`), so clearing keeps it. */
export function isExpandingValue(filter: DataTableFilterValueSpec, value: string | undefined): boolean {
  const expanding =
    'expandingValues' in filter ? (filter as { expandingValues?: readonly string[] }).expandingValues : undefined;
  return value !== undefined && !!expanding?.includes(value);
}

/** The dropdown filters among a table's filters; custom filters keep their own state. */
export function valueFilters(filters: readonly DataTableFilterSpec[] | undefined): DataTableFilterValueSpec[] {
  return (filters ?? []).filter(
    (filter): filter is DataTableFilterValueSpec => !('kind' in filter && filter.kind === 'custom'),
  );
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
