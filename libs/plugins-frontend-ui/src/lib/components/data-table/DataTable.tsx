// The shared data table, holding its sort, search and page in the URL or in local state unless given a `state`
// FEATURE: one sortable and filterable table for core and plugins
import type { DataTableProps } from './DataTableProps';
import { DataTableView } from './DataTableView';
import { LocalStateDataTable } from './LocalStateDataTable';
import { sortableColumnIds } from './sortableColumnIds';
import { UrlStateDataTable } from './UrlStateDataTable';

/**
 * A HeroUI table with sortable column headers (one column at a time), an optional search field and filters
 * (`filters`: dropdowns, or a custom editor), optional paging, and loading, error, empty and "no match" states. See `DataTableProps` and `DataTableColumn`.
 *
 * Without `state`, sort, search, filters and page live in the URL (`sort`, `q`, `page` and one param per dropdown
 * filter, prefixed by `urlPrefix`) when the table sorts, searches, filters or pages, else in local state. Server mode
 * needs a `state` from `useTableUrlState`, given the same `filters`.
 */
export function DataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  if (props.state) return <DataTableView {...props} state={props.state} />;
  const isInteractive =
    sortableColumnIds(props.columns).length > 0 ||
    !!props.search ||
    props.pageSize !== undefined ||
    !!props.filters?.length;
  if (props.persistInUrl === false || !isInteractive) return <LocalStateDataTable {...props} />;
  return <UrlStateDataTable {...props} />;
}
