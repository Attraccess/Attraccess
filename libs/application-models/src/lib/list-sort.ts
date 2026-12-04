// Sorting of a paged list: one whitelisted field and a direction
// FEATURE: server-paged tables sort across all rows

export const LIST_SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type ListSortDirection = (typeof LIST_SORT_DIRECTIONS)[number];

/** Without `sortBy` a list keeps its default order; `sortDirection` defaults to ascending. */
export interface ListSort<TField extends string> {
  sortBy?: TField;
  sortDirection?: ListSortDirection;
}
