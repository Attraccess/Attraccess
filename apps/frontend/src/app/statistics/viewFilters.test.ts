import { StatisticsViewFiltersDto, StatisticsViewPeriod } from '@attraccess/react-query-client';
import { expect, it } from 'vitest';
import { STATISTICS_PERIODS } from './statisticsPeriod';
import { filtersOf, sameFilters, withFilters } from './viewFilters';

const full: StatisticsViewFiltersDto = {
  period: StatisticsViewPeriod.CUSTOM,
  start: '2026-03-01',
  end: '2026-03-31',
  userIds: [7, 8],
  resourceIds: [4, 5],
  groupId: 3,
  maxSessionHours: 48,
};

it('writes every filter to the address and reads the same back, without the ones before', () => {
  const before = new URLSearchParams('period=custom&start=2020-01-01&end=2020-01-02&users=1&view=9&members.page=3');

  const params = withFilters(before, full, 2);

  expect(filtersOf(params)).toEqual(full);
  expect(params.get('view')).toBe('2');
  expect(params.has('members.page')).toBe(false);
  const none = { period: StatisticsViewPeriod.LAST_MONTH, userIds: [], resourceIds: [] };
  expect(withFilters(params, none).toString()).toBe('period=lastMonth');
});

it('tells filters apart by each of their values, but not by the order of a selection', () => {
  expect(sameFilters(full, { ...full, userIds: [8, 7], resourceIds: [5, 4] })).toBe(true);
  for (const change of [
    { period: StatisticsViewPeriod.LAST_MONTH },
    { start: '2026-03-02' },
    { end: '2026-03-30' },
    { userIds: [7] },
    { resourceIds: [] },
    { groupId: null },
    { maxSessionHours: 24 },
  ]) {
    expect(sameFilters(full, { ...full, ...change })).toBe(false);
  }
});

it('offers exactly the periods a view can store', () => {
  expect([...STATISTICS_PERIODS].sort()).toEqual(Object.values(StatisticsViewPeriod).sort());
});
