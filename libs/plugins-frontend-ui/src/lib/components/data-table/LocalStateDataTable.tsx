// A data table whose sort, search, filters and page live in component state, out of the URL
// FEATURE: tables in dialogs sort and filter without touching the page URL
import type { DataTableProps } from './DataTableProps';
import { DataTableView } from './DataTableView';
import { useLocalTableState } from './useLocalTableState';

export function LocalStateDataTable<T extends object>(props: Readonly<DataTableProps<T>>) {
  const state = useLocalTableState({ defaultSort: props.defaultSort, filters: props.filters });
  return <DataTableView {...props} state={state} />;
}
