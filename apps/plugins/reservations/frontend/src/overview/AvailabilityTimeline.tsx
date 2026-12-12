// Agenda for a few local days: one 24 h bar per day showing bookings and maintenance, with the
// entries listed underneath. Others' bookings read "Reserved"; names only appear when the API sent them.
import { Chip } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import { blockedSpansOf, peakConcurrency, type Span } from '../lib/occupancy';
import { addLocalDays, formatDayHeading, startOfLocalDay, type LocalDate } from '../lib/time';
import type { Availability, Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { StatusChip } from '../shared/StatusChip';

const MINUTE_MS = 60_000;

interface Entry {
  key: string;
  start: number;
  end: number;
  /** `requested` is the new time of a booking that waits for a manager; its own time is another entry. */
  kind: 'mine' | 'other' | 'pending' | 'requested' | 'maintenance';
  reservation?: Reservation;
}

const BAR_CLASS: Record<Entry['kind'], string> = {
  mine: 'rv:bg-accent',
  other: 'rv:bg-muted',
  pending: 'rv:bg-warning',
  requested: 'rv:bg-warning',
  maintenance: 'rv:bg-danger',
};

const visible = (reservation: Reservation) => reservation.status === 'pending' || reservation.status === 'confirmed';

function entriesOf(availability: Availability): Entry[] {
  const reservations = availability.reservations.filter(visible).map<Entry>((reservation) => ({
    key: `r${reservation.id}`,
    start: new Date(reservation.startTime).getTime(),
    end: new Date(reservation.endTime).getTime(),
    kind: reservation.status === 'pending' ? 'pending' : reservation.mine ? 'mine' : 'other',
    reservation,
  }));
  const requested = availability.reservations.filter(visible).flatMap<Entry>(({ change, ...reservation }) =>
    change
      ? [
          {
            key: `c${reservation.id}`,
            start: new Date(change.startTime).getTime(),
            end: new Date(change.endTime).getTime(),
            kind: 'requested',
            reservation: { ...reservation, change },
          },
        ]
      : [],
  );
  const maintenance = availability.maintenance.map<Entry>((span, index) => ({
    key: `m${index}`,
    start: new Date(span.startTime).getTime(),
    end: span.endTime ? new Date(span.endTime).getTime() : Number.MAX_SAFE_INTEGER,
    kind: 'maintenance',
  }));
  return [...reservations, ...requested, ...maintenance].sort((a, b) => a.start - b.start);
}

/**
 * Peak number of occupying bookings (incl. this one) per reservation entry, swept over the entry's buffered span
 * with the buffered spans the server plans with. That window is what a new booking at the same time has to fit
 * into, so "N of N" means the server refuses that time, even when the overlap only starts later in the period.
 */
function bookedCounts(reservations: Reservation[], entries: Entry[]): Map<string, number> {
  const spans = reservations.filter(visible).flatMap(blockedSpansOf);
  return new Map(
    entries.flatMap((entry) => {
      if (!entry.reservation) return [];
      const own = bufferedSpanOf(entry, entry.reservation);
      return [[entry.key, peakConcurrency(spans, own.start, own.end)] as const];
    }),
  );
}

const bufferedSpanOf = (entry: Entry, reservation: Reservation): Span => ({
  start: entry.start - reservation.bufferBeforeMinutes * MINUTE_MS,
  end: entry.end + reservation.bufferAfterMinutes * MINUTE_MS,
});

export function AvailabilityTimeline(props: Readonly<{ availability: Availability; days: LocalDate[] }>) {
  const { availability, days } = props;
  const { t } = useReservationsTranslations();
  const format = useFormatters(availability.timezone);
  const zone = availability.timezone;
  const entries = entriesOf(availability);
  const slots = availability.slots ?? 1;
  const booked = slots > 1 ? bookedCounts(availability.reservations, entries) : new Map<string, number>();

  return (
    <div className="rv:flex rv:flex-col rv:gap-4" data-cy="reservations-timeline">
      {days.map((day) => {
        const dayStart = startOfLocalDay(day, zone).getTime();
        const dayEnd = startOfLocalDay(addLocalDays(day, 1), zone).getTime();
        const dayEntries = entries.filter((entry) => entry.start < dayEnd && entry.end > dayStart);
        return (
          <section key={`${day.year}-${day.month}-${day.day}`} className="rv:flex rv:flex-col rv:gap-2">
            <h4 className="rv:text-sm rv:font-semibold">{formatDayHeading(day, zone, format.locale)}</h4>
            <div
              className="rv:relative rv:h-3 rv:overflow-hidden rv:rounded-full rv:bg-surface-secondary"
              role="img"
              aria-label={t('card.dayBarLabel')}
            >
              {dayEntries.map((entry) => {
                const left = ((Math.max(entry.start, dayStart) - dayStart) / (dayEnd - dayStart)) * 100;
                const width =
                  ((Math.min(entry.end, dayEnd) - Math.max(entry.start, dayStart)) / (dayEnd - dayStart)) * 100;
                return (
                  <span
                    key={entry.key}
                    className={`rv:absolute rv:top-0 rv:h-full ${BAR_CLASS[entry.kind]}`}
                    style={{ left: `${left}%`, width: `${Math.max(width, 0.8)}%` }}
                  />
                );
              })}
            </div>
            {dayEntries.length === 0 ? (
              <p className="rv:text-sm rv:text-muted">{t('card.free')}</p>
            ) : (
              <ul className="rv:flex rv:flex-col rv:gap-1">
                {dayEntries.map((entry) => (
                  <li key={entry.key} className="rv:flex rv:flex-wrap rv:items-center rv:gap-2 rv:text-sm">
                    <span className="rv:tabular-nums">
                      {format.time(new Date(entry.start))} –{' '}
                      {entry.end === Number.MAX_SAFE_INTEGER ? t('card.openEnd') : format.time(new Date(entry.end))}
                    </span>
                    {entry.kind === 'maintenance' ? (
                      <Chip size="sm" color="danger">
                        {t('card.maintenance')}
                      </Chip>
                    ) : (
                      <BookingLabel entry={entry} />
                    )}
                    {booked.has(entry.key) && <SlotsChip booked={booked.get(entry.key) ?? 0} total={slots} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Who has the time, as far as the API says, and whether it still waits for a manager. */
function BookingLabel({ entry: { kind, reservation } }: Readonly<{ entry: Entry }>) {
  const { t } = useReservationsTranslations();
  const name = reservation?.mine ? t('card.yours') : reservation?.userName;
  if (!reservation || !name) {
    if (kind === 'requested') return <span>{t('card.reservedChange')}</span>;
    return <span>{kind === 'pending' ? t('card.reservedPending') : t('card.reserved')}</span>;
  }
  return (
    <>
      <span>{name}</span>
      {kind === 'requested' ? (
        <Chip size="sm" color="warning" className="rv:whitespace-nowrap">
          {t('card.requestedChange')}
        </Chip>
      ) : (
        <StatusChip status={reservation.status} />
      )}
    </>
  );
}

function SlotsChip(props: Readonly<{ booked: number; total: number }>) {
  const { t } = useReservationsTranslations();
  return (
    <Chip
      size="sm"
      variant="soft"
      color={props.booked >= props.total ? 'danger' : 'default'}
      className="rv:whitespace-nowrap"
      data-cy="reservations-timeline-slots"
    >
      {t('card.slotsBooked', { booked: props.booked, total: props.total })}
    </Chip>
  );
}
