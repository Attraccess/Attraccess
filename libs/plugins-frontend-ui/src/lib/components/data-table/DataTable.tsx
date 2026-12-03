// The shared data table, holding its sort, search and page in the URL or in local state unless given a `state`
// FEATURE: one sortable and filterable table for core and plugins
import type { DataTableProps } from './DataTableProps';
import { DataTableView } from './DataTableView';
import { useLocalTableState } from './useLocalTableState';
import { useTableUrlState } from './useTableUrlState';

function sortableColumnIds<T extends object>(props: DataTableProps<T>) {
  return props.columns.filter((column) => column.sortable && !column.isActions).map((column) => column.id);
}

function UrlStateDataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  const state = useTableUrlState({
    prefix: props.urlPrefix,
    defaultSort: props.defaultSort,
    sortableColumns: sortableColumnIds(props),
  });
  return <DataTableView {...props} state={state} />;
}

function LocalStateDataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  const state = useLocalTableState({ defaultSort: props.defaultSort });
  return <DataTableView {...props} state={state} />;
}

/**
 * A HeroUI table with sortable column headers (one column at a time), an optional search field and filters, optional
 * paging, and loading, error, empty and "no match" states. See `DataTableProps` and `DataTableColumn`.
 *
 * Without `state`, sort, search and page live in the URL (`sort`, `q`, `page`, prefixed by `urlPrefix`) when the table
 * sorts, searches or pages, else in local state. Server mode needs a `state` from `useTableUrlState`.
 */
export function DataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  if (props.state) return <DataTableView {...props} state={props.state} />;
  const isInteractive = sortableColumnIds(props).length > 0 || !!props.search || props.pageSize !== undefined;
  if (props.persistInUrl === false || !isInteractive) return <LocalStateDataTable {...props} />;
  return <UrlStateDataTable {...props} />;
}
