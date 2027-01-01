import { useDateTimeLocale, useTranslations } from '@attraccess/plugins-frontend-ui';
import { getLocalTimeZone, parseDate } from '@internationalized/date';
import de from './de.json';
import en from './en.json';

/**
 * A time range in words: its name, or the days of a custom one. Used by the filter bar and the saved views. The days
 * are written short, so that both fit on a button on a phone.
 */
export function usePeriodText() {
  const { t } = useTranslations({ de, en });
  const format = new Intl.DateTimeFormat(useDateTimeLocale(), { day: 'numeric', month: 'numeric', year: '2-digit' });
  const day = (value: string) => format.format(parseDate(value).toDate(getLocalTimeZone()));

  return (period: string, start?: string | null, end?: string | null) =>
    period === 'custom' && start && end ? `${day(start)} – ${day(end)}` : t(`period.${period}`);
}
