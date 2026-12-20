import { AlertStatusIcon, Button } from '@attraccess/plugins-frontend-ui';
import { Alert } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import { localDateOf, toDateKey } from '../lib/time';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  reservation: Reservation;
  timezone: string | null;
  isPending: boolean;
  onConfirm: (reservation: Reservation) => void;
  onCancel: (reservation: Reservation) => void;
}

/**
 * "Are you still coming?" on the holder's own booking, while the 48 h reminder waits for an answer
 * (`awaitsConfirmation`). Confirming needs no second dialog: this is the question.
 */
export function ConfirmAttendancePrompt({ reservation, timezone, isPending, onConfirm, onCancel }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const dayOf = (value: string | Date) => toDateKey(localDateOf(new Date(value), format.zone));
  const time = format.time(reservation.startTime);
  const start =
    dayOf(reservation.startTime) === dayOf(new Date())
      ? t('confirm.startToday', { time })
      : t('confirm.startOn', { day: format.day(reservation.startTime), time });
  return (
    <Alert status="accent" data-cy={`reservations-confirm-prompt-${reservation.id}`}>
      <AlertStatusIcon status="accent" />
      <Alert.Content>
        <Alert.Title>{t('confirm.title')}</Alert.Title>
        <Alert.Description>
          {t('confirm.body', { resource: reservation.resourceName ?? `#${reservation.resourceId}`, start })}
        </Alert.Description>
        <div className="rv:mt-2 rv:flex rv:flex-wrap rv:gap-2">
          <Button
            size="sm"
            variant="primary"
            isPending={isPending}
            onPress={() => onConfirm(reservation)}
            data-cy="reservations-confirm-yes"
          >
            {t('confirm.yes')}
          </Button>
          {reservation.canCancel && (
            <Button
              size="sm"
              variant="secondary"
              isDisabled={isPending}
              onPress={() => onCancel(reservation)}
              data-cy="reservations-confirm-cancel"
            >
              {t('confirm.cancel')}
            </Button>
          )}
        </div>
      </Alert.Content>
    </Alert>
  );
}
