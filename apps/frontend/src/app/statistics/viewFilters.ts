// The filters of the statistics page as a whole: what a saved view stores, and its form in the URL
import { StatisticsViewFiltersDto, StatisticsViewPeriod } from '@attraccess/react-query-client';
import { isId, MAX_SESSION_HOURS, readIds, withoutTablePages } from './filterParams';
import { DEFAULT_PERIOD, readPeriod } from './statisticsPeriod';

/** The URL params that together say which figures are shown. */
const FILTER_PARAMS = ['period', 'start', 'end', 'users', 'resources', 'group', 'maxHours'];

/** The saved view that is open. */
export const VIEW_PARAM = 'view';

/** The page with a saved view as it is stored when the link is followed. */
export const viewHref = (id: string) => `/statistics?${VIEW_PARAM}=${id}`;

export const viewIdOf = (params: URLSearchParams) => {
  const value = params.get(VIEW_PARAM);
  return value !== null && isId(value) ? Number(value) : undefined;
};

/** The address says nothing about the figures, so the start view may fill it in. */
export const hasNoFilters = (params: URLSearchParams) => FILTER_PARAMS.every((name) => !params.has(name));

export function filtersOf(params: URLSearchParams): StatisticsViewFiltersDto {
  const { period, range } = readPeriod(params);
  const group = params.get('group');
  const maxHours = MAX_SESSION_HOURS.find((hours) => hours === params.get('maxHours'));
  return {
    period: period as StatisticsViewPeriod,
    start: period === 'custom' ? range.start.toString() : null,
    end: period === 'custom' ? range.end.toString() : null,
    userIds: readIds(params.getAll('users').join()).ids,
    resourceIds: readIds(params.getAll('resources').join()).ids,
    groupId: group !== null && isId(group) ? Number(group) : null,
    maxSessionHours: maxHours ? Number(maxHours) : null,
  };
}

/** Replaces all filters of the address. Tables keep their sorting and search, but start on their first page. */
export function withFilters(
  params: URLSearchParams,
  filters: StatisticsViewFiltersDto,
  viewId?: number,
): URLSearchParams {
  const next = withoutTablePages(params);
  [...FILTER_PARAMS, VIEW_PARAM].forEach((name) => next.delete(name));
  next.set('period', filters.period);
  if (filters.start && filters.end) {
    next.set('start', filters.start);
    next.set('end', filters.end);
  }
  if (filters.userIds.length > 0) next.set('users', filters.userIds.join(','));
  if (filters.resourceIds.length > 0) next.set('resources', filters.resourceIds.join(','));
  if (filters.groupId) next.set('group', String(filters.groupId));
  if (filters.maxSessionHours) next.set('maxHours', String(filters.maxSessionHours));
  if (viewId !== undefined) next.set(VIEW_PARAM, String(viewId));
  return next;
}

/** An address that names a period is never taken for the bare one, which may open the start view. */
export function withPeriod(params: URLSearchParams): URLSearchParams {
  if (params.has('period')) return params;
  const next = new URLSearchParams(params);
  // A view that is only named was not applied: it is gone, or could not be loaded. The figures are not its own.
  if (hasNoFilters(params)) next.delete(VIEW_PARAM);
  next.set('period', DEFAULT_PERIOD);
  return next;
}

export const STANDARD_FILTERS: StatisticsViewFiltersDto = {
  period: DEFAULT_PERIOD as StatisticsViewPeriod,
  userIds: [],
  resourceIds: [],
};

const comparable = (filters: StatisticsViewFiltersDto) =>
  JSON.stringify([
    filters.period,
    filters.period === 'custom' ? [filters.start, filters.end] : null,
    [...filters.userIds].sort((a, b) => a - b),
    [...filters.resourceIds].sort((a, b) => a - b),
    filters.groupId ?? null,
    filters.maxSessionHours ?? null,
  ]);

export const sameFilters = (first: StatisticsViewFiltersDto, second: StatisticsViewFiltersDto) =>
  comparable(first) === comparable(second);
