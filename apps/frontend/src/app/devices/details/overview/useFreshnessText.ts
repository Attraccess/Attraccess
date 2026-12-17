import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useOverviewTranslations } from './useOverviewTranslations';

/** "12 s ago" for a value seen lately, a date for an older one; null for one nobody saw. */
export function useFreshnessText(now: number) {
  const { t } = useOverviewTranslations();
  const formatTime = useDateTimeFormatter();
  return useCallback(
    (observedAt: string | null): string | null => {
      if (!observedAt) return null;
      const seconds = Math.max(0, Math.round((now - Date.parse(observedAt)) / 1_000));
      if (seconds < 60) return t('ago.seconds', { count: seconds });
      if (seconds < 3_600) return t('ago.minutes', { count: Math.floor(seconds / 60) });
      return String(formatTime(observedAt));
    },
    [now, t, formatTime],
  );
}
