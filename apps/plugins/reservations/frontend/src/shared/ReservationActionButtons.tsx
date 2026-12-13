import { Button } from '@attraccess/plugins-frontend-ui';
import type { ReservationAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';

interface Props {
  reservation: Reservation;
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
  /** Offers "Keep", the answer to the reminder before a booking. */
  showKeep?: boolean;
}

/** Exactly the actions the API says are possible for a booking. */
export function ReservationActionButtons({ reservation, onAction, onChange, showKeep }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const button = (action: ReservationAction, variant: 'primary' | 'secondary' | 'tertiary') => (
    <Button size="sm" variant={variant} onPress={() => onAction(action, reservation)}>
      {t(`actions.${action}.label`)}
    </Button>
  );
  return (
    <div className="rv:flex rv:flex-wrap rv:gap-2">
      {reservation.canDecide && button('approve', 'primary')}
      {reservation.canDecide && button('reject', 'secondary')}
      {reservation.canDecideChange && button('approve-change', 'primary')}
      {reservation.canDecideChange && button('reject-change', 'secondary')}
      {showKeep && reservation.canKeep && button('keep', 'secondary')}
      {reservation.canChange && (
        <Button size="sm" variant="secondary" onPress={() => onChange(reservation)}>
          {t(reservation.endOnly ? 'actions.change.endLabel' : 'actions.change.label')}
        </Button>
      )}
      {reservation.canEndEarly && button('end-early', 'secondary')}
      {reservation.canWithdrawChange && button('withdraw-change', 'secondary')}
      {reservation.canCancel && button('cancel', 'tertiary')}
    </div>
  );
}
