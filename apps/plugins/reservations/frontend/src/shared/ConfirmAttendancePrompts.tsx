import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { reservationAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';
import { useInvalidateReservations } from '../lib/queries';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { ConfirmAttendancePrompt } from './ConfirmAttendancePrompt';

interface Props {
  /** Any bookings: only the ones awaiting the holder's answer get a prompt. */
  reservations: readonly Reservation[];
  timezone: string | null;
  /** Opens the usual cancel confirmation. */
  onCancel: (reservation: Reservation) => void;
  /** As soon as the answer was sent, before the lists refetched. */
  onAnswered?: (reservation: Reservation) => void;
  /** After the "See you then" notice was closed. */
  onConfirmed?: () => void;
}

/**
 * One "Are you still coming?" prompt per booking that awaits confirmation. "Yes, I'm coming" sends the answer right
 * away; once the lists refetched, the prompt is gone and a short notice confirms it. The notices live here, not in
 * the prompt, so they outlast it.
 */
export function ConfirmAttendancePrompts({
  reservations,
  timezone,
  onCancel,
  onAnswered,
  onConfirmed,
}: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const invalidate = useInvalidateReservations();
  const [confirmed, setConfirmed] = useState<Reservation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (reservation: Reservation) => reservationAction(reservation, 'keep'),
    onSuccess: async (_, reservation) => {
      onAnswered?.(reservation);
      await invalidate();
      setConfirmed(reservation);
    },
    onError: (failure) => {
      setError(describeError(failure, t));
      void invalidate();
    },
  });

  const awaiting = reservations.filter((reservation) => reservation.awaitsConfirmation);

  return (
    <>
      {awaiting.length > 0 && (
        <div className="rv:flex rv:flex-col rv:gap-3" data-cy="reservations-confirm-prompts">
          {awaiting.map((reservation) => (
            <ConfirmAttendancePrompt
              key={reservation.id}
              reservation={reservation}
              timezone={timezone}
              isPending={mutation.isPending && mutation.variables?.id === reservation.id}
              onConfirm={(target) => mutation.mutate(target)}
              onCancel={onCancel}
            />
          ))}
        </div>
      )}
      <StatusDialog
        isOpen={confirmed !== null}
        onClose={() => {
          setConfirmed(null);
          onConfirmed?.();
        }}
        status="success"
        title={t('confirm.doneTitle')}
        data-cy="reservations-confirm-done"
      >
        {confirmed ? t('confirm.doneBody', { range: format.range(confirmed.startTime, confirmed.endTime) }) : ''}
      </StatusDialog>
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('actions.failedTitle')}
        data-cy="reservations-confirm-error"
      >
        {error ?? ''}
      </StatusDialog>
    </>
  );
}
