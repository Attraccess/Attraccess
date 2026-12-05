import { useMemo } from 'react';
import { useDebouncedQuery } from '@attraccess/plugins-frontend-ui';
import { useFindManyProjectsInfinite } from '@attraccess/react-query-client';
import type { ProjectOption } from './ProjectOption';

const PROJECTS_PAGE_SIZE = 50;
/** Reopening a picker within this time shows the loaded pages again instead of fetching every one of them anew. */
const PROJECTS_STALE_MS = 30_000;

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
  // A cleared search (also when the picker closes) applies at once, so a quick reopen does not fetch the old filter.
  const typedSearch = search.trim();
  const debouncedSearch = useDebouncedQuery(typedSearch);
  const effectiveSearch = debouncedSearch || undefined;

  const query = useFindManyProjectsInfinite(
    { query: { limit: PROJECTS_PAGE_SIZE, search: effectiveSearch, includeArchived } },
    undefined,
    { enabled: isOpen, staleTime: PROJECTS_STALE_MS },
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
    /** Text is typed into the search, whether or not the server has been asked about it yet. */
    isSearching: typedSearch !== '',
    /** Typed text the server has not been asked about yet; the list shown belongs to the previous search. */
    isSearchPending: typedSearch !== debouncedSearch,
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: query.fetchNextPage,
    // A failed later page is asked for again on its own; refetching would reload every page before it.
    retry: () => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch()),
  };
}
