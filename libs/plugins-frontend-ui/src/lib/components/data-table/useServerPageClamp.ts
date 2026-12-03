// Moves a server-paged table back to its last page when the requested page lies past the end
// FEATURE: a stale or hand-edited page number never shows an empty page
import { useEffect } from 'react';
import { pageCount } from './DataTablePagination';
import type { DataTableProps } from './DataTableProps';
import type { DataTableState } from './types';

/**
 * Client mode clamps the page in memory. In server mode the API answers a page past the end (a `page=9999` link,
 * or the last row of the last page removed) with no rows, so once the total is known this replaces the page in the
 * URL with the last one.
 */
export function useServerPageClamp<T extends object>(props: DataTableProps<T>, state: DataTableState): void {
  const { mode, isLoading, error, totalItems, pageSize } = props;
  const lastPage = pageSize && totalItems !== undefined ? pageCount(totalItems, pageSize) : undefined;
  const isPastEnd = mode === 'server' && !isLoading && !error && lastPage !== undefined && state.page > lastPage;
  const { setPage } = state;

  useEffect(() => {
    if (isPastEnd && lastPage !== undefined) setPage(lastPage, { replace: true });
  }, [isPastEnd, lastPage, setPage]);
}
