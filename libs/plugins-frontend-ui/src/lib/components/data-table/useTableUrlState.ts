// A table's sort, search, filters and page kept in URL search params, so reloads, back/forward and shared links restore them
// FEATURE: a table's view survives reloads, back/forward and shared links
import { useSearchParams } from 'react-router-dom';
import {
  filterUrlKey,
  isExpandingValue,
  isSameSort,
  parsePage,
  parseSort,
  readFilterValue,
  serializeSort,
  tableUrlKeys,
  valueFilters,
} from './tableUrlParams';
import type { DataTableSort, DataTableState, DataTableStateOptions } from './types';
import { useDebouncedQuery } from './useDebouncedQuery';
import { useUrlBackedValue } from './useUrlBackedValue';

/**
 * Keys: `sort=<column>:<asc|desc>`, `q=<text>`, `page=<n>` and one per dropdown filter (`<filter id>=<value>`), each
 * as `<prefix>.<key>` with a prefix. Other params of the page are kept. A sort, search or filter change goes back to
 * page 1; typing replaces the history entry instead of adding one per keystroke. Invalid sorts and pages fall back to
 * the defaults, and so does a filter value outside the filter's `options`; a filter's default value is never written.
 */
export function useTableUrlState(options: DataTableStateOptions = {}): DataTableState {
  const [params, setParams] = useSearchParams();
  const keys = tableUrlKeys(options.prefix);
  const sort = parseSort(params.get(keys.sort), options);
  const page = parsePage(params.get(keys.page));
  const filterSpecs = valueFilters(options.filters);
  const filters = Object.fromEntries(
    filterSpecs.map((filter) => [filter.id, readFilterValue(filter, params.get(filterUrlKey(filter, options.prefix)))]),
  );

  const update = (change: (next: URLSearchParams) => void, replace: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace },
    );

  const [query, setQuery, showQuery] = useUrlBackedValue(params.get(keys.query) ?? '', (next) =>
    update((search) => {
      if (next) search.set(keys.query, next);
      else search.delete(keys.query);
      search.delete(keys.page);
    }, true),
  );
  const debouncedQuery = useDebouncedQuery(query);

  return {
    sort,
    query,
    debouncedQuery,
    page,
    filters,
    setSort: (next: DataTableSort) =>
      update((search) => {
        if (isSameSort(next, options.defaultSort)) search.delete(keys.sort);
        else search.set(keys.sort, serializeSort(next));
        search.delete(keys.page);
      }, false),
    setQuery,
    setPage: (next: number, pageOptions?: { replace?: boolean }) =>
      update((search) => {
        if (next > 1) search.set(keys.page, String(next));
        else search.delete(keys.page);
      }, !!pageOptions?.replace),
    setFilter: (id: string, value: string) => {
      const filter = filterSpecs.find((candidate) => candidate.id === id);
      if (!filter) return;
      update((search) => {
        const key = filterUrlKey(filter, options.prefix);
        if (value === filter.defaultValue) search.delete(key);
        else search.set(key, value);
        search.delete(keys.page);
      }, false);
    },
    clearSearchAndFilters: (clearUrlParams?: (params: URLSearchParams) => void) => {
      // Shows the cleared search at once, even while a typed one is still on its way to the URL.
      showQuery('');
      update((search) => {
        search.delete(keys.query);
        for (const filter of filterSpecs) {
          if (!isExpandingValue(filter, filters[filter.id])) search.delete(filterUrlKey(filter, options.prefix));
        }
        search.delete(keys.page);
        clearUrlParams?.(search);
      }, false);
    },
  };
}
