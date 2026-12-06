// A table's sort, search, filters and page in component state, for tables whose view should not reach the URL
// FEATURE: tables in dialogs sort and filter without touching the page URL
import { useState } from 'react';
import { isExpandingValue, valueFilters } from './tableUrlParams';
import type { DataTableSort, DataTableState, DataTableStateOptions } from './types';
import { useDebouncedQuery } from './useDebouncedQuery';

/** Custom filters' `clearUrlParams` do not apply here: this state never touches the URL. */
export function useLocalTableState(
  options: Pick<DataTableStateOptions, 'defaultSort' | 'filters'> = {},
): DataTableState {
  const specs = valueFilters(options.filters);
  const defaults = Object.fromEntries(specs.map((filter) => [filter.id, filter.defaultValue]));
  const [sort, setSortState] = useState<DataTableSort | undefined>(options.defaultSort);
  const [query, setQueryState] = useState('');
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const debouncedQuery = useDebouncedQuery(query);

  return {
    sort,
    query,
    debouncedQuery,
    page,
    filters: { ...defaults, ...chosen },
    setPage,
    setSort: (next: DataTableSort) => {
      setSortState(next);
      setPage(1);
    },
    setQuery: (next: string) => {
      setQueryState(next);
      setPage(1);
    },
    setFilter: (id: string, value: string) => {
      if (!(id in defaults)) return;
      setChosen((current) => ({ ...current, [id]: value }));
      setPage(1);
    },
    clearSearchAndFilters: () => {
      setQueryState('');
      setChosen((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([id, value]) =>
            specs.some((filter) => filter.id === id && isExpandingValue(filter, value)),
          ),
        ),
      );
      setPage(1);
    },
  };
}
