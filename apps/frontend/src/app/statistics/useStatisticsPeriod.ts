import { DateValue, RangeValue } from '@heroui/react';
import { getLocalTimeZone } from '@internationalized/date';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rangeToDateBounds } from '../csv-export/date-range-section/compute-range';
import { withoutTablePages } from './filterParams';
import { readPeriod, StatisticsPeriod, writePeriod } from './statisticsPeriod';

/** The selected time range, kept in the URL, and the query params the statistics endpoints take. */
export function useStatisticsPeriod() {
  const [searchParams, setSearchParams] = useSearchParams();

  return useMemo(() => {
    const { period, range } = readPeriod(searchParams);
    const { start, end } = rangeToDateBounds(range, new Date());
    return {
      period,
      range,
      query: { start: start.toISOString(), end: end.toISOString(), timeZone: getLocalTimeZone() },
      setPeriod: (next: StatisticsPeriod) =>
        setSearchParams((params) => withoutTablePages(writePeriod(params, next, range))),
      setRange: (next: RangeValue<DateValue>) =>
        setSearchParams((params) => withoutTablePages(writePeriod(params, 'custom', next))),
    };
  }, [searchParams, setSearchParams]);
}
