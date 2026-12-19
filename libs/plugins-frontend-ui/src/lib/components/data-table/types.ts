// Types of the shared data table: column definitions, sort and the table state the URL or local state holds
// FEATURE: one sortable and filterable table for core and plugins
import type { ReactNode } from 'react';
import type { TableColumnProps, TableRowProps } from '@heroui/react';

export type DataTableSortDirection = 'ascending' | 'descending';

/** The single column a table is sorted by. */
export interface DataTableSort {
  column: string;
  direction: DataTableSortDirection;
}

/** A value a client-side table sorts or searches by. Empty values (null, undefined, '') always sort last. */
export type DataTableSortValue = string | number | boolean | Date | null | undefined;

export interface DataTableColumn<T> {
  /** Unique per table; the value of the `sort` URL param and, in server mode, of the API's `sortBy`. */
  id: string;
  header: ReactNode;
  /** Shows the header to screen readers only, e.g. above a column of buttons. */
  isHeaderHidden?: boolean;
  isRowHeader?: boolean;
  /** The header sorts on press. In client mode the column also needs `sortValue` or `compare`. */
  sortable?: boolean;
  /** Client mode: the value the column sorts by (locale-aware for strings, numeric, dates, booleans). */
  sortValue?: (row: T) => DataTableSortValue;
  /** Client mode: a custom comparison for ascending order; used instead of `sortValue`. */
  compare?: (a: T, b: T) => number;
  /** Client mode: the text search also matches this column (by `searchValue`, else `sortValue`). */
  searchable?: boolean;
  searchValue?: (row: T) => DataTableSortValue | DataTableSortValue[];
  /** Renders the cell of the default row. Not needed when the table renders its own rows (`renderRow`). */
  cell?: (row: T) => ReactNode;
  /** Applied to header and cells, e.g. `hidden md:table-cell` to hide the column on small screens. */
  className?: string;
  headerClassName?: string;
  cellClassName?: string;
  width?: TableColumnProps['width'];
  minWidth?: TableColumnProps['minWidth'];
  /**
   * The ⋮ `TableRowActions` column: pinned to the right edge, headed by `TableActionsColumnHeader`, never sortable.
   */
  isActions?: boolean;
}

/**
 * A column of a server-sorted table. A `sortable` column's id is one of the API's sort fields (`TSortField`, e.g.
 * `` `${UserSortField}` ``), so a typo or a field the API does not sort by fails to compile. Assignable to
 * `DataTableColumn<T>`.
 */
export type ServerDataTableColumn<T, TSortField extends string = string> =
  (DataTableColumn<T> & { sortable: true; id: TSortField }) | (DataTableColumn<T> & { sortable?: false });

/** One choice of a dropdown filter. */
export interface DataTableFilterOption {
  value: string;
  label: string;
}

/** What the table state needs to know of a dropdown filter: where its value lives and which value filters nothing. */
export interface DataTableFilterValueSpec {
  /** Unique per table; the URL param is `<prefix>.<id>` (or `id` without a prefix) unless `urlKey` names another. */
  id: string;
  /**
   * The value shown when the URL has none (or one outside `options`), never written to it. Usually the value that
   * filters nothing (e.g. "All"); with `expandingValues`, the narrower view (e.g. "Hide archived").
   */
  defaultValue: string;
  /** A fixed URL param instead of `<prefix>.<id>`, for a param other pages link to. */
  urlKey?: string;
}

/**
 * A dropdown filter in the table's toolbar, after the search field. Every filter of every table is a dropdown with a
 * visible label, so a yes/no filter is a dropdown with two values, not a switch. Changing it goes back to page 1.
 */
export interface DataTableSelectFilter<T = unknown> extends DataTableFilterValueSpec {
  kind?: 'select';
  label: string;
  options: readonly DataTableFilterOption[];
  /**
   * Values that show more rows than the default instead of fewer (e.g. "include archived"). They do not count as an
   * active filter, so an empty result shows the empty message, not "no match".
   */
  expandingValues?: readonly string[];
  /**
   * Client mode: whether a row passes the filter's value. Not called for `defaultValue`, unless the filter has
   * `expandingValues` (then the default is a narrower view that must filter too).
   */
  matches?: (row: T, value: string) => boolean;
  'data-cy'?: string;
}

/**
 * A filter editor too rich for a dropdown (several conditions, dates, an Apply button). It owns its state and renders
 * on its own row below the search field and dropdowns; the table only asks whether it is active and how to clear it.
 */
export interface DataTableCustomFilter {
  kind: 'custom';
  id: string;
  content: ReactNode;
  /** It narrows the rows; an empty result then offers to clear the search and the filters. */
  isActive: boolean;
  /** Clears filter state kept outside the URL. */
  onClear?: () => void;
  /**
   * Clears filter params the editor keeps in the URL. Runs inside the table's own URL change, because two separate
   * changes in one event would overwrite each other.
   */
  clearUrlParams?: (params: URLSearchParams) => void;
}

export type DataTableFilter<T = unknown> = DataTableSelectFilter<T> | DataTableCustomFilter;

/** The filters a table state reads: dropdown filters by their spec; custom filters are ignored. */
export type DataTableFilterSpec = DataTableFilterValueSpec | Pick<DataTableCustomFilter, 'kind' | 'id'>;

/** Sort, search, filters and page of one table, kept in the URL (`useTableUrlState`) or in local state. */
export interface DataTableState {
  sort: DataTableSort | undefined;
  setSort: (sort: DataTableSort) => void;
  /** The search text as typed. */
  query: string;
  /** The search text after the user stopped typing for about 300 ms; what a server query should use. */
  debouncedQuery: string;
  setQuery: (query: string) => void;
  /** 1-based. */
  page: number;
  /** `replace` corrects the page without a history entry. */
  setPage: (page: number, options?: { replace?: boolean }) => void;
  /** The value of each dropdown filter the state was given, by filter id; its `defaultValue` when none is set. */
  filters: Readonly<Record<string, string>>;
  /** Sets one dropdown filter and goes back to page 1. */
  setFilter: (id: string, value: string) => void;
  /**
   * Clears the search and every dropdown filter that narrows the rows (expanding values stay) and goes back to page 1,
   * in one change. `clearUrlParams` clears the URL params of custom filters in that same change.
   */
  clearSearchAndFilters: (clearUrlParams?: (params: URLSearchParams) => void) => void;
}

export interface DataTableStateOptions {
  /** Prefixes the URL params (`<prefix>.sort`, `<prefix>.q`, `<prefix>.page`) when a page has several tables. */
  prefix?: string;
  /** The sort shown when the URL has none; the table's natural order. */
  defaultSort?: DataTableSort;
  /** Column ids a `sort` param may name; any other value falls back to `defaultSort`. */
  sortableColumns?: readonly string[];
  /** The table's filters; the state holds the values of its dropdown filters. Pass the same list to `DataTable`. */
  filters?: readonly DataTableFilterSpec[];
}

export interface DataTableErrorState {
  title?: string;
  description?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

/** `data-*` attributes such as `data-cy` and `data-testid` pass through to the DOM. */
export type DataTableDataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined };

export type DataTableRowProps = Omit<TableRowProps<object>, 'id' | 'children' | 'columns'> & DataTableDataAttributes;
