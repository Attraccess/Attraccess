import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Label, TextArea, TextField } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { reservationAction, type ReservationAction } from '../api';
import type { ChangeOutcome } from '../booking/ChangeBookingForm';
import { ChangeBookingModal } from '../booking/ChangeBookingModal';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';
import { useInvalidateReservations } from '../lib/queries';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Pending {
  action: ReservationAction;
  reservation: Reservation;
}

interface Changed {
  reservation: Reservation;
  outcome: ChangeOutcome;
}

const WITH_REASON = new Set<ReservationAction>(['approve', 'reject', 'approve-change', 'reject-change']);
/** Mails show the text of an approval as a comment; everything else is a reason. */
const WITH_COMMENT = new Set<ReservationAction>(['approve', 'approve-change']);

const STATUS: Record<ReservationAction, 'info' | 'warning' | 'error'> = {
  keep: 'info',
  approve: 'info',
  'approve-change': 'info',
  reject: 'warning',
  'reject-change': 'warning',
  'withdraw-change': 'warning',
  'end-early': 'error',
  cancel: 'error',
};

/**
 * Confirmation flow for every state-changing reservation action, and the dialog to change a booking. Nothing is sent
 * before the user confirms in a StatusDialog; failures show a localised error dialog.
 */
export function useReservationActions(
  options: { timezone?: string | null; onDone?: (action: ReservationAction) => void } = {},
) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(options.timezone);
  const invalidate = useInvalidateReservations();
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState<Reservation | null>(null);
  const [changed, setChanged] = useState<Changed | null>(null);

  const mutation = useMutation({
    mutationFn: ({ action, reservation }: Pending) => reservationAction(reservation, action, reason.trim()),
    onSuccess: async (_, { action }) => {
      setPending(null);
      setReason('');
      await invalidate();
      options.onDone?.(action);
    },
    onError: (failure) => {
      setPending(null);
      setError(describeError(failure, t));
      void invalidate();
    },
  });

  const ask = (action: ReservationAction, reservation: Reservation) => {
    setReason('');
    setPending({ action, reservation });
  };

  const close = () => {
    if (!mutation.isPending) setPending(null);
  };

  // Managers acting on somebody else's booking, and every approval decision, may explain themselves.
  const reasonAllowed = (current: Pending) =>
    WITH_REASON.has(current.action) || (current.action === 'cancel' && !current.reservation.mine);

  const describeChange = ({ reservation, outcome }: Changed) => {
    const time = reservation.change ?? reservation;
    return t(`change.result.${outcome}.body`, {
      range: format.range(time.startTime, time.endTime),
      current: format.range(reservation.startTime, reservation.endTime),
    });
  };

  const dialogs: ReactNode = (
    <>
      <StatusDialog
        isOpen={pending !== null}
        onClose={close}
        status={pending ? STATUS[pending.action] : 'info'}
        title={pending ? t(`actions.${pending.action}.title`) : ''}
        action={{
          label: pending ? t(`actions.${pending.action}.confirm`) : '',
          onPress: () => pending && mutation.mutate(pending),
          isPending: mutation.isPending,
        }}
        closeLabel={t(
          pending?.action === 'cancel' || pending?.action === 'end-early' ? 'actions.cancel.back' : 'common.back',
        )}
        data-cy="reservations-action-dialog"
      >
        {pending && (
          <div className="rv:flex rv:flex-col rv:gap-3">
            <p>
              {t(`actions.${pending.action}.body`, {
                resource: pending.reservation.resourceName ?? '',
                range: format.range(pending.reservation.startTime, pending.reservation.endTime),
                until: format.end(pending.reservation.startTime, pending.reservation.endTime),
                requested: pending.reservation.change
                  ? format.range(pending.reservation.change.startTime, pending.reservation.change.endTime)
                  : '',
              })}
            </p>
            {reasonAllowed(pending) && (
              <TextField value={reason} onChange={setReason}>
                <Label>{t(WITH_COMMENT.has(pending.action) ? 'actions.commentLabel' : 'actions.reasonLabel')}</Label>
                <TextArea maxLength={500} rows={2} />
              </TextField>
            )}
          </div>
        )}
      </StatusDialog>
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('actions.failedTitle')}
        data-cy="reservations-action-error"
      >
        {error ?? ''}
      </StatusDialog>
      <ChangeBookingModal
        reservation={changing}
        onClose={() => setChanging(null)}
        onChanged={(reservation, outcome) => setChanged({ reservation, outcome })}
      />
      <StatusDialog
        isOpen={changed !== null}
        onClose={() => setChanged(null)}
        status={changed?.outcome === 'waiting' || changed?.outcome === 'stillPending' ? 'info' : 'success'}
        title={changed ? t(`change.result.${changed.outcome}.title`) : ''}
        data-cy="reservations-changed-dialog"
      >
        {changed ? describeChange(changed) : ''}
      </StatusDialog>
    </>
  );

  return { ask, change: setChanging, dialogs, isPending: mutation.isPending };
}
