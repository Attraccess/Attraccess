import { useMemo } from 'react';
import { useDateTimeLocale } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import {
  browserTimeZone,
  endsOnStartDay,
  formatDate,
  formatDateTime,
  formatDay,
  formatDuration,
  formatTime,
  localTimeKey,
  noonOf,
} from './time';

type Instant = string | Date;

/**
 * Date/time formatting in the plugin timezone (falls back to the browser's). Dates and times follow the user's
 * date/time locale preference, like core; durations follow the UI language.
 */
export function useFormatters(timezone?: string | null) {
  const { language } = useReservationsTranslations();
  const locale = useDateTimeLocale();
  return useMemo(() => {
    const zone = timezone || browserTimeZone();
    const time = (value: Instant) => formatTime(value, zone, locale);
    const day = (value: Instant) => formatDay(value, zone, locale);
    const dateTime = (value: Instant) => formatDateTime(value, zone, locale);
    const dayTime = (value: Instant) => `${day(value)}, ${time(value)}`;
    // The end names its day when that is not the day of the start.
    const until = (start: Instant, end: Instant, withDay: (value: Instant) => string) =>
      endsOnStartDay(start, end, zone) ? time(end) : withDay(end);
    return {
      zone,
      locale,
      time,
      /** `HH:mm` on the local clock, as the API takes it. */
      timeKey: (value: Instant) => localTimeKey(new Date(value), zone),
      /** "Thu 17 Dec" for an instant. */
      day,
      /** "Thu 17 Dec" for a `YYYY-MM-DD` day. */
      dayKey: (dateKey: string) => day(noonOf(dateKey, zone)),
      date: (value: Instant) => formatDate(value, zone, locale),
      dateTime,
      /** "Thu 17 Dec, 14:00". */
      dayTime,
      duration: (minutes: number) => formatDuration(minutes, language),
      range: (start: Instant, end: Instant) => `${dateTime(start)} – ${until(start, end, dateTime)}`,
      /** "14:00 – 15:00"; with both days when the booking ends on another one. */
      times: (start: Instant, end: Instant) =>
        endsOnStartDay(start, end, zone) ? `${time(start)} – ${time(end)}` : `${dayTime(start)} – ${dayTime(end)}`,
      /** The end alone: "15:00", with its day when that is not the day of the start. */
      end: (start: Instant, end: Instant) => until(start, end, dayTime),
      /** "Thu 17 Dec, 14:00 – 15:00". */
      span: (start: Instant, end: Instant) => `${dayTime(start)} – ${until(start, end, dayTime)}`,
    };
  }, [timezone, locale, language]);
}
