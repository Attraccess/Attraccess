import { useMemo } from 'react';
import { useDebounce } from '@attraccess/plugins-frontend-ui';
import { useFindManyProjectsInfinite } from '@attraccess/react-query-client';
import type { ProjectOption } from './ProjectOption';

export const PROJECTS_PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

interface UseProjectOptionsParams {
  /** Nothing is fetched while the picker is closed. */
  isOpen: boolean;
  /** The live search text; the request follows it with a short delay. */
  search: string;
  includeArchived?: boolean;
}

/**
 * The projects the picker offers: the ones the user may use, filtered by name on the server and loaded page by page.
 */
export function useProjectOptions({ isOpen, search, includeArchived }: UseProjectOptionsParams) {
  const debouncedSearch = useDebounce(search.trim(), SEARCH_DEBOUNCE_MS);
  // The live text is checked too: closing clears it at once while the debounced copy lags, and a quick reopen must
  // not show (or fetch) the previous filter.
  const effectiveSearch = search.trim() ? debouncedSearch || undefined : undefined;

  const query = useFindManyProjectsInfinite(
    { query: { limit: PROJECTS_PAGE_SIZE, search: effectiveSearch, includeArchived } },
    undefined,
    { enabled: isOpen },
  );

  // Paging is offset based, so a project created or renamed between two pages can repeat a row.
  const projects = useMemo(() => {
    const byId = new Map<number, ProjectOption>();
    for (const page of query.data?.pages ?? []) {
      for (const project of page.data) {
        byId.set(project.id, { id: project.id, name: project.name });
      }
    }
    return [...byId.values()];
  }, [query.data]);

  return {
    projects,
    isSearching: effectiveSearch !== undefined,
    isLoading: query.isLoading,
    isError: query.isError,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
  };
}
