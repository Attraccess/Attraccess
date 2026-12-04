// The API query params of a table's sort: `sortBy` and `sortDirection`
// FEATURE: server-paged tables sort across all rows
import type { DataTableSort } from './types';

export interface ApiSortParams<TField = string, TDirection = 'asc' | 'desc'> {
  sortBy?: TField;
  sortDirection?: TDirection;
}

/**
 * Spread into a list query; no sort gives no params, so the endpoint keeps its default order. The type parameters
 * take the generated client's field and direction enums, e.g. `toApiSort<UserSortField, SortDirection>(state.sort)`;
 * the table's column ids must be those field values.
 */
export function toApiSort<TField = string, TDirection = 'asc' | 'desc'>(
  sort: DataTableSort | undefined,
): ApiSortParams<TField, TDirection> {
  if (!sort) return {};
  return {
    sortBy: sort.column as TField,
    sortDirection: (sort.direction === 'descending' ? 'desc' : 'asc') as TDirection,
  };
}
