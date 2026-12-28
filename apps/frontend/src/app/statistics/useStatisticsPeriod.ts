import { DateValue, RangeValue } from '@heroui/react';
import { getLocalTimeZone } from '@internationalized/date';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rangeToDateBounds } from '../csv-export/date-range-section/compute-range';
import { readPeriod, StatisticsPeriod, writePeriod } from './statisticsPeriod';

/** The selected time range, kept in the URL, and the query params both statistics endpoints take. */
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
        setSearchParams((params) => writePeriod(params, next, range), { replace: true }),
      setRange: (next: RangeValue<DateValue>) =>
        setSearchParams((params) => writePeriod(params, 'custom', next), { replace: true }),
    };
  }, [searchParams, setSearchParams]);
}
