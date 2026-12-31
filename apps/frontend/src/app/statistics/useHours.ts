import { useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { HOURS_FORMAT, MINUTES_PER_HOUR } from '../projects/details/components/hours';

/** Formats minutes as hours, e.g. "12.5 h", without a line break before the unit. */
export function useHours() {
  const formatNumber = useNumberFormatter(HOURS_FORMAT);
  return useCallback((minutes: number) => `${formatNumber(minutes / MINUTES_PER_HOUR)}\u00a0h`, [formatNumber]);
}
