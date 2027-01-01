import { StatisticsViewDto } from '@attraccess/react-query-client';
import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { hasNoFilters, viewIdOf, withFilters } from './viewFilters';

interface ViewsQuery {
  data?: StatisticsViewDto[];
  isError: boolean;
  isFetchedAfterMount: boolean;
}

/**
 * An address without filters opens the start view, and one that only names a view (a dashboard tile) opens that view.
 * Both replace the history entry, so that Back leaves the page.
 */
export function useStartView(views: ViewsQuery) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { key } = useLocation();
  // Entries that turned out to show the standard: marking a start view must not move the page away from them.
  const standardEntries = useRef(new Set<string>());

  const isBare = hasNoFilters(searchParams);
  const isOpen = isBare && !standardEntries.current.has(key);
  const isAnswered = views.isFetchedAfterMount || views.isError;
  const viewId = viewIdOf(searchParams);
  const target =
    isOpen && isAnswered
      ? views.data?.find((view) => (viewId === undefined ? view.isStartView : view.id === viewId))
      : undefined;

  // Not a layout effect: on the first mount the router does not listen yet while those run.
  useEffect(() => {
    if (!isOpen || !isAnswered) return;
    if (target) setSearchParams((params) => withFilters(params, target.filters, target.id), { replace: true });
    else standardEntries.current.add(key);
  }, [isOpen, isAnswered, target, key, setSearchParams]);

  return {
    /** No figures are asked for until it is known which ones. */
    isWaiting: isOpen && (!isAnswered || !!target),
    hasFailed: isBare && views.isError && !views.data,
  };
}
