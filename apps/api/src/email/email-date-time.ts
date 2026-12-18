import { validateDateTimeLocale } from '@attraccess/shared';
import { serverTimeZone } from '../common/server-time-zone';

/** The date and time format of an email language: `18 Dec 2026, 12:38 CET` and `18.12.2026, 12:38 MEZ`. */
const LANGUAGE_FORMATS: Record<'en' | 'de', { locale: string; month: 'short' | '2-digit' }> = {
  en: { locale: 'en-GB', month: 'short' },
  de: { locale: 'de-DE', month: '2-digit' },
};

/**
 * Formats the date and time of an email. A valid date/time formatting locale of the recipient wins, otherwise
 * the format of the email language applies. Always in the zone of the server (`TZ`), named after the time.
 */
export function emailDateTimeFormatter(
  language: string,
  dateTimeLocale?: string | null,
  timeZone: string = serverTimeZone(),
): (value: Date | string | null | undefined) => string | null {
  const custom = validateDateTimeLocale(dateTimeLocale).locale;
  const preset = LANGUAGE_FORMATS[language === 'de' ? 'de' : 'en'];
  const locale = custom ?? preset.locale;
  const month = custom ? '2-digit' : preset.month;
  return (value) => {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : null;
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month,
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone,
    }).format(date);
  };
}
