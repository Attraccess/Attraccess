import type { ResourceHeaderFact, ResourceSectionSummary } from '@attraccess/plugins-frontend-sdk';
import { localDateOf, toDateKey } from '../lib/time';
import type { Reservation } from '../lib/types';

type Translate = (key: string, data?: Record<string, unknown>) => string;

export interface Span {
  start: number;
  end: number;
  mine: boolean;
}

interface Format {
  zone: string;
  locale: string;
  time: (value: Date) => string;
}

/** Bookings that start before `to`, by start. */
export function spansOf(reservations: Reservation[], to: Date): Span[] {
  return reservations
    .map((entry) => ({
      start: new Date(entry.startTime).getTime(),
      end: new Date(entry.endTime).getTime(),
      mine: entry.mine,
    }))
    .filter((span) => span.start < to.getTime())
    .sort((a, b) => a.start - b.start);
}

const dayKey = (time: number, zone: string) => toDateKey(localDateOf(new Date(time), zone));

const weekday = (time: number, { zone, locale }: Format) =>
  new Intl.DateTimeFormat(locale, { timeZone: zone, weekday: 'short' }).format(time);

/** The summary card's value and hint, and the header fact for the next booking still to start. */
export function describeBookings(
  spans: Span[],
  now: number,
  format: Format,
  t: Translate,
): { summary: ResourceSectionSummary; fact?: ResourceHeaderFact } {
  const live = spans.filter((span) => span.end > now);
  const hint = t('section.count', { count: live.length });
  const isToday = (time: number) => dayKey(time, format.zone) === dayKey(now, format.zone);
  const clock = (time: number) => format.time(new Date(time));
  const dated = (time: number) => `${weekday(time, format)} ${clock(time)}`;
  const spoken = (time: number) => (isToday(time) ? t('section.today', { time: clock(time) }) : dated(time));

  const upcoming = live.find((span) => span.start > now);
  const fact = upcoming && {
    label: t('section.nextBooking'),
    value: isToday(upcoming.start) ? clock(upcoming.start) : dated(upcoming.start),
  };

  const first = live[0];
  if (!first) return { summary: { value: t('section.none'), hint } };
  // The viewer's own running booking wins over other people's on a resource with several slots.
  const running = live.filter((span) => span.start <= now);
  const current = running.find((span) => span.mine) ?? running[0];
  const value = current
    ? t(current.mine ? 'section.yoursUntil' : 'section.bookedUntil', { time: spoken(current.end) })
    : t(first.mine ? 'section.yours' : 'section.next', { time: spoken(first.start) });
  return { summary: { value, hint }, fact };
}
