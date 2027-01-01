// Time ranges of the statistics page and their form in the URL
import { DateValue, RangeValue } from '@heroui/react';
import { CalendarDate, getLocalTimeZone, parseDate, today } from '@internationalized/date';
import { computeRange } from '../csv-export/date-range-section/compute-range';

export const STATISTICS_PERIODS = ['last30d', 'lastMonth', 'last12m', 'thisYear', 'lastYear', 'custom'] as const;

export type StatisticsPeriod = (typeof STATISTICS_PERIODS)[number];

export const DEFAULT_PERIOD: StatisticsPeriod = 'last12m';

function periodRange(period: StatisticsPeriod, now: CalendarDate): RangeValue<DateValue> {
  switch (period) {
    case 'last12m':
      return { start: now.subtract({ years: 1 }).add({ days: 1 }), end: now };
    case 'lastYear':
      return { start: new CalendarDate(now.year - 1, 1, 1), end: new CalendarDate(now.year - 1, 12, 31) };
    default:
      return computeRange(period) ?? { start: now, end: now };
  }
}

function parseDay(value: string | null): CalendarDate | null {
  if (!value) return null;
  try {
    return parseDate(value);
  } catch {
    return null;
  }
}

/** The period in the URL; a missing, unknown or reversed one becomes the default. */
export function readPeriod(
  params: URLSearchParams,
  now = today(getLocalTimeZone()),
): { period: StatisticsPeriod; range: RangeValue<DateValue> } {
  const period = STATISTICS_PERIODS.find((known) => known === params.get('period')) ?? DEFAULT_PERIOD;
  if (period !== 'custom') return { period, range: periodRange(period, now) };
  const start = parseDay(params.get('start'));
  const end = parseDay(params.get('end'));
  if (start && end && start.compare(end) <= 0) return { period, range: { start, end } };
  return { period: DEFAULT_PERIOD, range: periodRange(DEFAULT_PERIOD, now) };
}

/** The URL params with another period. A custom one starts with the range shown so far. */
export function writePeriod(
  params: URLSearchParams,
  period: StatisticsPeriod,
  range: RangeValue<DateValue>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set('period', period);
  if (period === 'custom') {
    next.set('start', range.start.toString());
    next.set('end', range.end.toString());
  } else {
    next.delete('start');
    next.delete('end');
  }
  return next;
}
