import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { ModalCloseTrigger, ModalHeader, ModalHeading } from '@heroui/react';
import type { ReservationAction } from '../api';
import { BookingForm } from '../booking/BookingForm';
import { useReservationsTranslations } from '../i18n';
import type { Availability, Reservation } from '../lib/types';

interface Props {
  resourceId: number;
  resourceName?: string;
  availability: Availability;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onBooked: (reservation: Reservation) => void;
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
}

/** The booking dialog. The form is mounted with it, so every opening starts clean. */
export function BookingModal(props: Readonly<Props>) {
  const { resourceId, resourceName, availability, isOpen, onOpenChange } = props;
  const { t } = useReservationsTranslations();
  return (
    <StandardModal isOpen={isOpen} onOpenChange={onOpenChange} size="md" data-cy="reservations-booking-modal">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader className="rv:pe-8">
        <ModalHeading>
          {resourceName ? t('booking.title', { resource: resourceName }) : t('booking.titleGeneric')}
        </ModalHeading>
      </ModalHeader>
      <BookingForm
        resourceId={resourceId}
        rules={availability.rules}
        slots={availability.slots}
        onBooked={props.onBooked}
        onClose={() => onOpenChange(false)}
        onAction={props.onAction}
        onChange={(reservation) => {
          onOpenChange(false);
          props.onChange(reservation);
        }}
      />
    </StandardModal>
  );
}
