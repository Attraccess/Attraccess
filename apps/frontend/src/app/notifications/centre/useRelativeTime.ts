import { useCallback, useMemo } from 'react';
import { useDateTimeLocale, useNow } from '@attraccess/plugins-frontend-ui';

const STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.35],
  ['month', 12],
  ['year', Number.POSITIVE_INFINITY],
];

/** Formats a past moment as "5 minutes ago" in the user's locale; refreshed every minute. */
export function useRelativeTime() {
  const locale = useDateTimeLocale();
  const now = useNow(60_000);
  const formatter = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }), [locale]);

  return useCallback(
    (value: string | Date) => {
      let amount = (new Date(value).getTime() - now.getTime()) / 1000;
      for (const [unit, size] of STEPS) {
        if (Math.abs(amount) < size) return formatter.format(Math.round(amount), unit);
        amount /= size;
      }
      return formatter.format(Math.round(amount), 'year');
    },
    [formatter, now],
  );
}
