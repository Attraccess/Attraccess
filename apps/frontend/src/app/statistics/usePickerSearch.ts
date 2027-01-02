import { useDebouncedQuery, useUrlBackedValue } from '@attraccess/plugins-frontend-ui';
import { useRef, useState } from 'react';

/** The part of an infinite query a picker needs. */
interface PickerList {
  isLoading: boolean;
  isError: boolean;
  isFetchNextPageError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  refetch: () => unknown;
  fetchNextPage: () => unknown;
}

/** Changes the selection; `replace` keeps the browser history as it is. */
export type SelectionChange = (ids: number[], replace?: boolean) => void;

/** The options of a picker's list query: reopening within this time shows the loaded pages instead of asking again. */
export const PICKER_STALE_MS = 30_000;

/** Whether a picker is open and what is searched in it, for a list the server searches and sends page by page. */
export function usePickerSearch(selectedIds: number[], onChange: SelectionChange) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  // Picking five entries is one step back in the history, not five. Going back while the picker is open leaves its
  // selection, and the next pick is a new step.
  const lastPicked = useRef<string>(undefined);
  const typed = search.trim();
  const debounced = useDebouncedQuery(typed);
  // The URL changes a moment after a pick. The next pick has to start from the selection that includes it.
  const [joined, , showSelection] = useUrlBackedValue(selectedIds.join(), () => undefined);
  const shownIds = joined ? joined.split(',').map(Number) : [];

  return {
    isOpen,
    /** The selection as the picker shows it. */
    selectedIds: shownIds,
    /** What to ask the server for. */
    query: debounced || undefined,
    /** The props of `SearchableMultiSelect` for this search and the list it found. */
    pickerProps: (list: PickerList) => ({
      search,
      onSearchChange: setSearch,
      isSearchPending: typed !== debounced,
      isOpen,
      onOpenChange: (open: boolean) => {
        lastPicked.current = undefined;
        setIsOpen(open);
        if (!open) setSearch('');
      },
      onChange: (ids: number[]) => {
        onChange(ids, lastPicked.current === joined);
        showSelection(ids.join());
        lastPicked.current = isOpen ? ids.join() : undefined;
      },
      isLoading: list.isLoading,
      isError: list.isError,
      // A failed later page is asked for again on its own; refetching would reload every page before it.
      onRetry: () => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch()),
      hasNextPage: list.hasNextPage,
      isFetchingNextPage: list.isFetchingNextPage,
      onLoadMore: () => void list.fetchNextPage(),
    }),
  };
}
