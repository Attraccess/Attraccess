import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { ReservationAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { OwnBookings } from '../shared/OwnBookings';

interface Props {
  bookings: Reservation[];
  timezone: string;
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
}

/** Shown instead of the form: the person has as many bookings here as allowed, and can make room right away. */
export function LimitReached({ bookings, timezone, onAction, onChange }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:flex-col rv:gap-4" data-cy="reservations-limit-reached">
      <StatusAlert status="warning" title={t('booking.limitTitle', { count: bookings.length })}>
        {t('booking.limitBody')}
      </StatusAlert>
      <OwnBookings bookings={bookings} timezone={timezone} onAction={onAction} onChange={onChange} />
    </div>
  );
}
