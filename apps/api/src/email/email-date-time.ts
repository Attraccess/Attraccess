import { validateDateTimeLocale } from '@attraccess/shared';
import { serverTimeZone } from '../common/server-time-zone';

/** The date and time format of an email language: `1 Dec 2026, 12:38 CET` and `01.12.2026, 12:38 MEZ`. */
const LANGUAGE_FORMATS: Record<
  'en' | 'de',
  { locale: string; day: 'numeric' | '2-digit'; month: 'short' | '2-digit' }
> = {
  en: { locale: 'en-GB', day: 'numeric', month: 'short' },
  de: { locale: 'de-DE', day: '2-digit', month: '2-digit' },
};

/**
 * The locale an email writes dates and times in: the recipient's valid date/time formatting locale, otherwise the
 * one of the email language (`en-GB`, `de-DE`). Every date and time in one email uses it.
 */
export function emailDateTimeLocale(language: string, dateTimeLocale?: string | null): string {
  return validateDateTimeLocale(dateTimeLocale).locale ?? LANGUAGE_FORMATS[language === 'de' ? 'de' : 'en'].locale;
}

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
  const format = new Intl.DateTimeFormat(custom ?? preset.locale, {
    day: custom ? '2-digit' : preset.day,
    month: custom ? '2-digit' : preset.month,
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  });
  return (value) => {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : null;
    return format.format(date);
  };
}
