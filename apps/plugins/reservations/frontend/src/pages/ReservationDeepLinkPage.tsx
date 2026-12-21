import { PageHeader, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';
import { useReservation, usePluginTimezone } from '../lib/queries';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { ChangeRequestInfo } from '../shared/ChangeRequestInfo';
import { ConfirmAttendancePrompts } from '../shared/ConfirmAttendancePrompts';
import { ReservationActionButtons } from '../shared/ReservationActionButtons';
import { StatusChip } from '../shared/StatusChip';
import { TimezoneHint } from '../shared/TimezoneHint';
import { useReservationActions } from '../shared/useReservationActions';

const isActive = (reservation: Reservation) =>
  (reservation.status === 'pending' || reservation.status === 'confirmed') &&
  new Date(reservation.endTime).getTime() > Date.now();

/**
 * `/reservations/:id?action=keep|cancel`, the target of mail links. Opening it only reads the booking. A booking
 * awaiting the holder's answer shows "Are you still coming?", whose buttons are the explicit answer; `cancel` opens
 * the cancel confirmation.
 */
export function ReservationDeepLinkPage() {
  const { t } = useReservationsTranslations();
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const id = Number(params.id);
  const validId = Number.isInteger(id) && id > 0;
  // Only the two actions mail links carry; anything else is ignored like a missing parameter.
  const requestedParam = search.get('action');
  const requested = requestedParam === 'keep' || requestedParam === 'cancel' ? requestedParam : null;
  const timezone = usePluginTimezone();
  const format = useFormatters(timezone);
  const query = useReservation(id);
  const actions = useReservationActions({
    timezone,
    // The answer to a mail ends here; after anything else the booking stays worth looking at.
    onDone: (action) => {
      if (action === 'cancel') navigate('/reservations');
    },
  });
  const [prompted, setPrompted] = useState(false);
  // After "Yes, I'm coming" the refetched booking no longer awaits an answer: that is no reason for the notice below.
  const [answered, setAnswered] = useState(false);

  const reservation = query.data;
  const canCancel = requested === 'cancel' && reservation?.canCancel === true;
  useEffect(() => {
    if (!reservation || !canCancel || prompted) return;
    actions.ask('cancel', reservation);
    setPrompted(true);
  }, [reservation, canCancel, prompted, actions]);

  return (
    <div className="rv:flex rv:flex-col rv:gap-6" data-cy="reservations-detail-page">
      <PageHeader title={t('detail.title')} backTo="/reservations" noMargin />
      {timezone && <TimezoneHint timezone={timezone} />}
      {(query.isError || !validId) && (
        <StatusAlert status="danger" title={t('detail.loadFailed')}>
          {validId ? describeError(query.error, t) : t('errors.RESERVATION_NOT_FOUND')}
        </StatusAlert>
      )}
      {validId && !query.isError && (!reservation || !timezone) && (
        <TableDataLoadingIndicator label={t('common.loading')} />
      )}
      {reservation && timezone && (
        <Card>
          <Card.Header>
            <Card.Title>{reservation.resourceName ?? `#${reservation.resourceId}`}</Card.Title>
            <Card.Description>{format.range(reservation.startTime, reservation.endTime)}</Card.Description>
          </Card.Header>
          <Card.Content className="rv:flex rv:flex-col rv:gap-3">
            <StatusChip status={reservation.status} />
            {reservation.change && <ChangeRequestInfo change={reservation.change} timezone={timezone} />}
            {reservation.userName && <p className="rv:text-sm">{t('detail.holder', { name: reservation.userName })}</p>}
            {reservation.note && <p className="rv:text-sm rv:wrap-anywhere">{reservation.note}</p>}
            <ConfirmAttendancePrompts
              reservations={[reservation]}
              timezone={timezone}
              onCancel={(target) => actions.ask('cancel', target)}
              onAnswered={() => setAnswered(true)}
              onConfirmed={() => navigate('/reservations')}
            />
            {/* Once the dialog was offered, a later change (e.g. after cancelling) is no reason to warn. */}
            {requested === 'cancel' && !canCancel && !prompted && (
              <StatusAlert status="warning">{t('detail.cannotCancel')}</StatusAlert>
            )}
            {requested === 'keep' &&
              !reservation.awaitsConfirmation &&
              !answered &&
              (isActive(reservation) ? (
                <StatusAlert status="accent" data-cy="reservations-detail-not-awaiting">
                  {t('detail.notAwaiting')}
                </StatusAlert>
              ) : (
                <StatusAlert status="warning" data-cy="reservations-detail-inactive">
                  {t('detail.inactive')}
                </StatusAlert>
              ))}
            <ReservationActionButtons
              reservation={reservation}
              onAction={actions.ask}
              onChange={actions.change}
              hideCancel={reservation.awaitsConfirmation}
            />
          </Card.Content>
        </Card>
      )}
      {actions.dialogs}
    </div>
  );
}
