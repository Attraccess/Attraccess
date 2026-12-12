import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { ModalCloseTrigger, ModalHeader, ModalHeading } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { ChangeBookingForm, type ChangeOutcome } from './ChangeBookingForm';

interface Props {
  /** The booking to change; null while the dialog is closed. */
  reservation: Reservation | null;
  onClose: () => void;
  onChanged: (reservation: Reservation, outcome: ChangeOutcome) => void;
}

/** Moves, lengthens or shortens a booking, with the same choice of times as a new one. */
export function ChangeBookingModal({ reservation, onClose, onChanged }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  return (
    <StandardModal
      isOpen={reservation !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="md"
      data-cy="reservations-change-modal"
    >
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader className="rv:pe-8">
        <ModalHeading>
          {reservation?.resourceName
            ? t('change.title', { resource: reservation.resourceName })
            : t('change.titleGeneric')}
        </ModalHeading>
      </ModalHeader>
      {reservation && (
        <ChangeBookingForm key={reservation.id} reservation={reservation} onChanged={onChanged} onClose={onClose} />
      )}
    </StandardModal>
  );
}
