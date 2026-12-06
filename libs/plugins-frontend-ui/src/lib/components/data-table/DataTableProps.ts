// Props of the shared data table
// FEATURE: one sortable and filterable table for core and plugins
import type { ReactElement, ReactNode } from 'react';
import type { TableContentProps } from '@heroui/react';
import type {
  DataTableColumn,
  DataTableDataAttributes,
  DataTableErrorState,
  DataTableFilter,
  DataTableRowProps,
  DataTableSort,
  DataTableSortValue,
  DataTableState,
} from './types';

export interface DataTableSearchOptions<T> {
  placeholder?: string;
  /** Client mode: more values the search matches besides the `searchable` columns. */
  fields?: (row: T) => DataTableSortValue[];
}

export interface DataTableProps<T extends object> {
  'aria-label': string;
  columns: readonly DataTableColumn<T>[];
  /** Client mode: all rows; server mode: the rows of the current page. */
  rows: readonly T[] | undefined;
  /** Defaults to the row's `id`. */
  getRowId?: (row: T) => string | number;
  /** Props of the default row, e.g. `onAction`, `className`, `data-cy`. */
  rowProps?: (row: T) => DataTableRowProps;
  /** Renders a whole `TableRow` instead of the default row built from the columns' `cell`s. */
  renderRow?: (row: T) => ReactElement;
  /**
   * `client` (default) sorts, filters and pages `rows` in memory. `server` only reports sort, search and page through
   * `state`; the caller passes them to its API query and gives the current page as `rows` and `totalItems`.
   */
  mode?: 'client' | 'server';
  /** Server mode: the number of rows across all pages. */
  totalItems?: number;
  /** Shows a search field. */
  search?: boolean | DataTableSearchOptions<T>;
  /**
   * The table's filters, shown after the search field: dropdowns first, then custom editors on their own row. A
   * change goes back to page 1, and an empty result offers to clear the search and the filters. Dropdown values live
   * in `state` (pass the same list to `useTableUrlState`), or in the table's own URL or local state without one.
   */
  filters?: readonly DataTableFilter<T>[];
  /** Other controls of the bar after the filters, e.g. a create button. Not for filters: use `filters`. */
  toolbar?: ReactNode;
  /**
   * Shown instead of the table below `md` while there are rows, e.g. a card list; the toolbar, paging and the empty,
   * loading and error states stay the table's own.
   */
  smallScreenContent?: ReactNode;
  /** Pages the table with this many rows per page. */
  pageSize?: number;
  /** The table's state from `useTableUrlState` or `useLocalTableState`. Required in server mode. */
  state?: DataTableState;
  /** Without `state`: prefixes the URL params when a page has several tables. */
  urlPrefix?: string;
  /** Without `state`: the sort shown by default, the table's natural order. */
  defaultSort?: DataTableSort;
  /** Without `state`: `false` keeps sort, search and page out of the URL (e.g. a table in a dialog). */
  persistInUrl?: boolean;
  isLoading?: boolean;
  /**
   * Server mode: the rows are an earlier query's, shown while this one loads (react-query `isPlaceholderData` with
   * `placeholderData: keepPreviousData`). The page is then not clamped to the earlier total.
   */
  isPlaceholderData?: boolean;
  loadingLabel?: string;
  error?: DataTableErrorState | null;
  emptyContent?: ReactNode;
  emptyMessage?: string;
  /** Re-renders the rows when values they use outside the row data change. */
  dependencies?: readonly unknown[];
  contentProps?: Omit<TableContentProps, 'children' | 'aria-label' | 'sortDescriptor' | 'onSortChange'> &
    DataTableDataAttributes;
  className?: string;
  'data-cy'?: string;
}
