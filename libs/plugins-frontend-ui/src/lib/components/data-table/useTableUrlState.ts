// A table's sort, search and page kept in URL search params, so reloads, back/forward and shared links restore them
// FEATURE: a table's view survives reloads, back/forward and shared links
import { useSearchParams } from 'react-router-dom';
import { isSameSort, parsePage, parseSort, serializeSort, tableUrlKeys } from './tableUrlParams';
import type { DataTableSort, DataTableState, DataTableStateOptions } from './types';
import { useDebouncedQuery } from './useDebouncedQuery';

/**
 * Keys: `sort=<column>:<asc|desc>`, `q=<text>`, `page=<n>`, each as `<prefix>.<key>` with a prefix. Other params of
 * the page are kept. A sort or search change goes back to page 1; typing replaces the history entry instead of
 * adding one per keystroke. Invalid values fall back to the defaults.
 */
export function useTableUrlState(options: DataTableStateOptions = {}): DataTableState {
  const [params, setParams] = useSearchParams();
  const keys = tableUrlKeys(options.prefix);
  const sort = parseSort(params.get(keys.sort), options);
  const query = params.get(keys.query) ?? '';
  const page = parsePage(params.get(keys.page));
  const debouncedQuery = useDebouncedQuery(query);

  const update = (change: (next: URLSearchParams) => void, replace: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace },
    );

  return {
    sort,
    query,
    debouncedQuery,
    page,
    setSort: (next: DataTableSort) =>
      update((search) => {
        if (isSameSort(next, options.defaultSort)) search.delete(keys.sort);
        else search.set(keys.sort, serializeSort(next));
        search.delete(keys.page);
      }, false),
    setQuery: (next: string) =>
      update((search) => {
        if (next) search.set(keys.query, next);
        else search.delete(keys.query);
        search.delete(keys.page);
      }, true),
    setPage: (next: number) =>
      update((search) => {
        if (next > 1) search.set(keys.page, String(next));
        else search.delete(keys.page);
      }, false),
  };
}
