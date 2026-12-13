import type { ReservationAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { ChangeRequestInfo } from './ChangeRequestInfo';
import { ReservationActionButtons } from './ReservationActionButtons';
import { StatusChip } from './StatusChip';

interface Props {
  /** Nearest first. */
  bookings: Reservation[];
  timezone: string;
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
}

/** The caller's live bookings of one resource with what can be done with them. */
export function OwnBookings({ bookings, timezone, onAction, onChange }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  if (bookings.length === 0) return null;
  return (
    <ul
      aria-label={t('card.ownBookings')}
      className="rv:flex rv:flex-col rv:divide-y rv:divide-separator"
      data-cy="reservations-own-bookings"
    >
      {bookings.map((booking) => (
        <li
          key={booking.id}
          className="rv:flex rv:flex-wrap rv:items-center rv:justify-between rv:gap-2 rv:py-2"
          data-cy={`reservations-own-booking-${booking.id}`}
        >
          <div className="rv:flex rv:min-w-0 rv:flex-col rv:gap-1 rv:text-sm">
            {new Date(booking.startTime).getTime() <= Date.now() && (
              <span className="rv:font-medium">{t('card.current')}</span>
            )}
            <span className="rv:flex rv:flex-wrap rv:items-center rv:gap-2">
              {format.range(booking.startTime, booking.endTime)}
              <StatusChip status={booking.status} />
            </span>
            {booking.change && <ChangeRequestInfo change={booking.change} timezone={timezone} />}
          </div>
          <ReservationActionButtons reservation={booking} onAction={onAction} onChange={onChange} />
        </li>
      ))}
    </ul>
  );
}
