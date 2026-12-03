// Types of the shared data table: column definitions, sort and the table state the URL or local state holds
// FEATURE: one sortable and filterable table for core and plugins
import type { Key, ReactElement, ReactNode } from 'react';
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

/** Sort, search and page of one table, kept in the URL (`useTableUrlState`) or in local state. */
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
}

export interface DataTableStateOptions {
  /** Prefixes the URL params (`<prefix>.sort`, `<prefix>.q`, `<prefix>.page`) when a page has several tables. */
  prefix?: string;
  /** The sort shown when the URL has none; the table's natural order. */
  defaultSort?: DataTableSort;
  /** Column ids a `sort` param may name; any other value falls back to `defaultSort`. */
  sortableColumns?: readonly string[];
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

export type DataTableRowRenderer<T> = (row: T) => ReactElement;
export type DataTableRowKey = Key;
