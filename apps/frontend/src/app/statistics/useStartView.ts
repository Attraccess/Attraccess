import { StatisticsViewDto } from '@attraccess/react-query-client';
import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { hasNoFilters, viewIdOf, withFilters, withPeriod } from './viewFilters';

interface ViewsQuery {
  data?: StatisticsViewDto[];
  isFetchedAfterMount: boolean;
}

/** Kept with the history entry, so that the notice goes with the next change. */
interface EntryState {
  isViewGone?: boolean;
}

/**
 * An address without filters opens the start view, and one that only names a view (a dashboard tile) opens that view.
 * Without such a view the address gets the standard period, so that it means the same figures from then on. Both
 * replace the history entry, so that Back leaves the page. While the views cannot be loaded the address stays as it
 * is, and opens its view once they are there.
 */
export function useStartView(views: ViewsQuery) {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useLocation().state as EntryState | null;

  const isBare = hasNoFilters(searchParams);
  const isAnswered = views.isFetchedAfterMount;
  const saved = isBare && isAnswered ? views.data : undefined;
  const viewId = viewIdOf(searchParams);
  const target = saved?.find((view) => (viewId === undefined ? view.isStartView : view.id === viewId));

  // Not a layout effect: on the first mount the router does not listen yet while those run.
  useEffect(() => {
    if (!saved) return;
    const open = (params: URLSearchParams) =>
      target ? withFilters(params, target.filters, target.id) : withPeriod(params);
    const entry: EntryState = { isViewGone: !target && viewId !== undefined };
    setSearchParams(open, { replace: true, state: entry });
  }, [saved, target, viewId, setSearchParams]);

  return {
    /** No figures are asked for until it is known which ones. */
    isWaiting: isBare && (!isAnswered || !!target),
    hasFailed: isBare && isAnswered && !views.data,
    isViewGone: !!state?.isViewGone,
  };
}
