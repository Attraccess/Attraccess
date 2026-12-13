import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';

interface Props {
  reservation: Reservation;
  timeChanged: boolean;
  /** Whether a manager has to approve the new time. */
  waits: boolean;
}

/** Tells what saving the change leads to: an approval, a longer wait, or a notice to the holder. */
export function ChangeEffectNotes({ reservation, timeChanged, waits }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  if (!reservation.mine) {
    return <StatusAlert status="accent">{t(timeChanged ? 'change.byManager' : 'change.foreign')}</StatusAlert>;
  }
  if (waits) return <StatusAlert status="accent">{t('change.approvalNeeded')}</StatusAlert>;
  if (timeChanged && reservation.status === 'pending') {
    return <StatusAlert status="accent">{t('change.stillWaits')}</StatusAlert>;
  }
  return null;
}
