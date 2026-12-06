// A data table whose sort, search, filters and page live in the URL
// FEATURE: a table's view survives reloads, back/forward and shared links
import type { DataTableProps } from './DataTableProps';
import { DataTableView } from './DataTableView';
import { sortableColumnIds } from './sortableColumnIds';
import { useTableUrlState } from './useTableUrlState';

export function UrlStateDataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  const state = useTableUrlState({
    prefix: props.urlPrefix,
    defaultSort: props.defaultSort,
    sortableColumns: sortableColumnIds(props.columns),
    filters: props.filters,
  });
  return <DataTableView {...props} state={state} />;
}
