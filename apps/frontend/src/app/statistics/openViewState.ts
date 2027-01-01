import { StatisticsViewDto, StatisticsViewFiltersDto } from '@attraccess/react-query-client';
import { filtersOf, sameFilters, STANDARD_FILTERS, viewIdOf } from './viewFilters';

interface ShownAddress {
  views: StatisticsViewDto[] | undefined;
  /** The address does not have the filters of its view yet. */
  isWaiting: boolean;
  searchParams: URLSearchParams;
  /** The address has a filter that cannot be read. */
  isInvalid: boolean;
  canSeeOthers: boolean;
}

/** The saved view that is open, and how the filters shown differ from it and from the standard. */
export function openViewState({ views, isWaiting, searchParams, isInvalid, canSeeOthers }: ShownAddress) {
  const openViewId = viewIdOf(searchParams);
  // While it waits, nothing may be compared or saved.
  const openView = isWaiting ? undefined : views?.find((view) => view.id === openViewId);
  // Viewers who only see their own figures cannot choose people, so those make no difference to them.
  const applied = (given: StatisticsViewFiltersDto) => (canSeeOthers ? given : { ...given, userIds: [] });
  const current = applied(filtersOf(searchParams));

  return {
    openView,
    current,
    isChanged: !!openView && !sameFilters(current, applied(openView.filters)),
    // Also closes an open view that is the standard.
    canReset: isInvalid || !!openView || !sameFilters(current, STANDARD_FILTERS),
  };
}
