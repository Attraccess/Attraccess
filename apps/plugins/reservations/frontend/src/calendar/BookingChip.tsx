import { Link, cn } from '@heroui/react';
import type { CSSProperties } from 'react';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { bookingTone } from './bookingTone';

interface Props {
  reservation: Reservation;
  timezone: string | null;
  /** Names the holder (the "all" scope, where bookings of other people show). */
  showUser?: boolean;
  /** Leaves out the time, for a bar whose position already shows it. */
  hideTime?: boolean;
  /** Leaves out the resource, for a row that already names it. */
  hideResource?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** One booking in the calendar; opens its page. The status is part of the accessible name. */
export function BookingChip({
  reservation,
  timezone,
  showUser,
  hideTime,
  hideResource,
  className,
  style,
}: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const resource = reservation.resourceName ?? `#${reservation.resourceId}`;
  const times = format.times(reservation.startTime, reservation.endTime);
  const who = reservation.mine ? t('calendar.me') : (reservation.userName ?? t('calendar.someone'));
  const parts = [hideTime ? null : times, hideResource ? null : resource, showUser ? who : null].filter(Boolean);
  const label = `${resource}, ${times}, ${showUser ? `${who}, ` : ''}${t(`status.${reservation.status}`)}`;
  return (
    <Link
      href={`/reservations/${reservation.id}`}
      aria-label={label}
      className={cn(
        'rv:block rv:min-w-0 rv:max-w-full rv:overflow-hidden rv:rounded-md rv:px-1.5 rv:py-0.5 rv:text-xs rv:no-underline',
        bookingTone(reservation.status),
        reservation.mine && showUser && 'rv:font-semibold',
        className,
      )}
      style={style}
      data-cy={`reservations-calendar-booking-${reservation.id}`}
    >
      {/* Narrow cells truncate the chip; hovering shows all of it (Link drops `title`). */}
      <span className="rv:block rv:truncate" title={label}>
        {parts.join(' · ')}
      </span>
    </Link>
  );
}
