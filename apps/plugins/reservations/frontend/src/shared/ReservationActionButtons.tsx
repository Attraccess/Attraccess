import { Button } from '@attraccess/plugins-frontend-ui';
import type { AskedAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';

interface Props {
  reservation: Reservation;
  onAction: (action: AskedAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
  /** Leaves out "Cancel booking" where an "Are you still coming?" prompt next to it already offers it. */
  hideCancel?: boolean;
}

/**
 * Exactly the actions the API says are possible for a booking. Confirming attendance is not one of them: that answer
 * belongs to the "Are you still coming?" question (ConfirmAttendancePrompt), not to a list row.
 */
export function ReservationActionButtons({ reservation, onAction, onChange, hideCancel = false }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const button = (action: AskedAction, variant: 'primary' | 'secondary' | 'tertiary') => (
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
      {reservation.canChange && (
        <Button size="sm" variant="secondary" onPress={() => onChange(reservation)}>
          {t(reservation.endOnly ? 'actions.change.endLabel' : 'actions.change.label')}
        </Button>
      )}
      {reservation.canEndEarly && button('end-early', 'secondary')}
      {reservation.canWithdrawChange && button('withdraw-change', 'secondary')}
      {reservation.canCancel && !hideCancel && button('cancel', 'tertiary')}
    </div>
  );
}
