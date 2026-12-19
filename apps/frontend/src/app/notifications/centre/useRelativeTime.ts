import { useCallback } from 'react';
import { useNow, useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { formatRelativeTime } from '../../dashboard/widgets/relativeTime';
import en from './en.json';
import de from './de.json';

/**
 * Formats a past moment as "5 minutes ago" in the user's language, like the dashboard does, and "just now" under a
 * minute; refreshed every minute.
 */
export function useRelativeTime() {
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  const now = useNow(60_000);

  return useCallback(
    (value: string | Date) => formatRelativeTime(new Date(value), language, now) ?? t('justNow'),
    [language, now, t],
  );
}
