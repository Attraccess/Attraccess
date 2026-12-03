// A table's sort, search and page in component state, for tables whose view should not reach the URL
// FEATURE: tables in dialogs sort and filter without touching the page URL
import { useState } from 'react';
import type { DataTableSort, DataTableState, DataTableStateOptions } from './types';
import { useDebouncedQuery } from './useDebouncedQuery';

export function useLocalTableState(options: Pick<DataTableStateOptions, 'defaultSort'> = {}): DataTableState {
  const [sort, setSortState] = useState<DataTableSort | undefined>(options.defaultSort);
  const [query, setQueryState] = useState('');
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebouncedQuery(query);

  return {
    sort,
    query,
    debouncedQuery,
    page,
    setPage,
    setSort: (next: DataTableSort) => {
      setSortState(next);
      setPage(1);
    },
    setQuery: (next: string) => {
      setQueryState(next);
      setPage(1);
    },
  };
}
