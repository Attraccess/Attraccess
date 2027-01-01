import { DateValue, RangeValue } from '@heroui/react';
import { getLocalTimeZone, parseDate, today } from '@internationalized/date';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rangeToDateBounds } from '../csv-export/date-range-section/compute-range';
import { withoutTablePages } from './filterParams';
import { readPeriod, StatisticsPeriod, writePeriod } from './statisticsPeriod';
import { withPeriod } from './viewFilters';

/** The selected time range, kept in the URL, and the query params the statistics endpoints take. */
export function useStatisticsPeriod() {
  const [searchParams, setSearchParams] = useSearchParams();

  // A named range moves along, also in a tab that stays open overnight.
  const day = today(getLocalTimeZone()).toString();

  return useMemo(() => {
    const { period, range } = readPeriod(searchParams, parseDate(day));
    const { start, end } = rangeToDateBounds(range, new Date());
    return {
      period,
      range,
      query: { start: start.toISOString(), end: end.toISOString(), timeZone: getLocalTimeZone() },
      setPeriod: (next: StatisticsPeriod) =>
        setSearchParams((params) => withoutTablePages(writePeriod(withPeriod(params), next, range))),
      setRange: (next: RangeValue<DateValue>) =>
        setSearchParams((params) => withoutTablePages(writePeriod(withPeriod(params), 'custom', next))),
    };
  }, [day, searchParams, setSearchParams]);
}
