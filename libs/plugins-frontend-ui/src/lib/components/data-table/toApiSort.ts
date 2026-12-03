// The API query params of a table's sort: `sortBy` and `sortDirection`
// FEATURE: server-paged tables sort across all rows
import type { DataTableSort } from './types';

export interface ApiSortParams<TColumn extends string = string> {
  sortBy?: TColumn;
  sortDirection?: 'asc' | 'desc';
}

/** Spread into a list query; no sort gives no params, so the endpoint keeps its default order. */
export function toApiSort<TColumn extends string = string>(sort: DataTableSort | undefined): ApiSortParams<TColumn> {
  if (!sort) return {};
  return { sortBy: sort.column as TColumn, sortDirection: sort.direction === 'descending' ? 'desc' : 'asc' };
}
