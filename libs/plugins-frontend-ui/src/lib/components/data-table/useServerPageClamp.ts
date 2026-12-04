// Moves a server-paged table back to its last page when the requested page lies past the end
// FEATURE: a stale or hand-edited page number never shows an empty page
import { useEffect } from 'react';
import type { DataTableProps } from './DataTableProps';
import { pageCount } from './pageCount';
import type { DataTableState } from './types';

/**
 * The last page (1 for an empty result) when the shown response is the API's settled answer for a page past the end:
 * no rows, the query's own data (not an earlier one kept as `isPlaceholderData`) and no error. Without rows data
 * (`rows` undefined, e.g. a failed request the table is not told about) the page is kept.
 */
function pastEndLastPage<T extends object>(props: DataTableProps<T>, page: number): number | undefined {
  const { mode, isLoading, isPlaceholderData, error, rows, totalItems, pageSize } = props;
  if (mode !== 'server' || isLoading || isPlaceholderData || error || !pageSize) return undefined;
  if (rows?.length !== 0 || totalItems === undefined) return undefined;
  const lastPage = pageCount(totalItems, pageSize);
  return page > lastPage ? lastPage : undefined;
}

/**
 * Client mode clamps the page in memory. In server mode the API answers a page past the end (a `page=9999` link,
 * or the last rows of the last page removed) with no rows but the real total, so this then replaces the page in the
 * URL with the last one.
 */
export function useServerPageClamp<T extends object>(props: DataTableProps<T>, state: DataTableState): void {
  const lastPage = pastEndLastPage(props, state.page);
  const { setPage } = state;

  useEffect(() => {
    if (lastPage !== undefined) setPage(lastPage, { replace: true });
  }, [lastPage, setPage]);
}
