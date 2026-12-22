import { Button, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useReservationsTranslations } from '../i18n';
import { describeCode } from '../lib/errors';
import { useMyReservations, useResourceName } from '../lib/queries';
import { browserTimeZone } from '../lib/time';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { useAvailabilityAhead, WEEK_DAYS } from '../lib/useAvailabilityAhead';
import { ConfirmAttendancePrompts } from '../shared/ConfirmAttendancePrompts';
import { LoadError } from '../shared/LoadError';
import { OwnBookings } from '../shared/OwnBookings';
import { TimezoneHint } from '../shared/TimezoneHint';
import { useReservationActions } from '../shared/useReservationActions';
import { BookingModal } from './BookingModal';
import { NextOnMachine } from './NextOnMachine';
import { WeekDrawer } from './WeekDrawer';

/** Actions row and content; the host draws the section's heading. */
function Body({ actions, children }: Readonly<{ actions?: ReactNode; children: ReactNode }>) {
  return (
    <div className="rv:w-full rv:break-inside-avoid rv:flex rv:flex-col rv:gap-3" data-cy="reservations-card">
      {actions && <div className="rv:flex rv:flex-wrap rv:items-center rv:justify-end rv:gap-2">{actions}</div>}
      {children}
    </div>
  );
}

/**
 * Body of the `resource.overview` section: Reserve, the own bookings and the next few on the machine this week (the
 * week the section summary describes, from the same request). The full week is behind "Show week". Renders nothing
 * until the first answer says reservations are enabled (so the card never flashes on resources without them), and
 * nothing while they are disabled.
 */
export function ReservationsCard({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useReservationsTranslations();
  const [bookingOpen, setBookingOpen] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);
  const [booked, setBooked] = useState<Reservation | null>(null);

  const { query, availability } = useAvailabilityAhead(resourceId, WEEK_DAYS);
  // Live bookings of every resource, nearest first.
  const mine = useMyReservations('upcoming');
  const ownBookings = useMemo(
    () => (mine.data ?? []).filter((reservation) => reservation.resourceId === resourceId),
    [mine.data, resourceId],
  );
  const resourceName = useResourceName(resourceId);
  const actions = useReservationActions({ timezone: availability?.timezone });
  const format = useFormatters(availability?.timezone);

  if (availability?.enabled === false) return null;

  if (!availability) {
    // A failed first load still shows the card with Retry; a pending one shows nothing yet.
    return query.isError ? (
      <Body>
        <LoadError
          title={t('card.loadFailed')}
          error={query.error}
          onRetry={() => void query.refetch()}
          data-cy="reservations-load-error"
        />
      </Body>
    ) : null;
  }

  // At the limit the dialog still opens: it lists the bookings to cancel or change.
  const { allowed, reason } = availability.canBook;
  const canOpenBooking = allowed || reason === 'USER_BOOKING_LIMIT';
  const reserve = () => setBookingOpen(true);

  return (
    <Body
      actions={
        canOpenBooking ? (
          <Button variant="primary" onPress={reserve} data-cy="reservations-reserve">
            {t('card.reserve')}
          </Button>
        ) : (
          <Chip size="sm" data-cy="reservations-cannot-book">
            {reason ? describeCode(reason, t) : t('card.cannotBook')}
          </Chip>
        )
      }
    >
      <div className="rv:flex rv:flex-col rv:gap-4">
        {availability.timezone !== browserTimeZone() && <TimezoneHint timezone={availability.timezone} />}
        <ConfirmAttendancePrompts
          reservations={ownBookings}
          timezone={availability.timezone}
          onCancel={(reservation) => actions.ask('cancel', reservation)}
        />
        {ownBookings.length > 0 && (
          <section className="rv:flex rv:flex-col rv:gap-1">
            <h4 className="rv:text-sm rv:font-semibold">{t('card.ownBookings')}</h4>
            <OwnBookings
              bookings={ownBookings}
              timezone={availability.timezone}
              onAction={actions.ask}
              onChange={actions.change}
            />
          </section>
        )}
        <NextOnMachine availability={availability} />
        <div>
          <Button size="sm" variant="secondary" onPress={() => setWeekOpen(true)} data-cy="reservations-show-week">
            {t('card.showWeek')}
          </Button>
        </div>
      </div>
      <WeekDrawer
        resourceId={resourceId}
        availability={availability}
        isOpen={weekOpen}
        onOpenChange={setWeekOpen}
        onReserve={canOpenBooking ? reserve : undefined}
      />
      <BookingModal
        resourceId={resourceId}
        resourceName={resourceName}
        availability={availability}
        isOpen={bookingOpen}
        onOpenChange={setBookingOpen}
        onBooked={setBooked}
        onAction={actions.ask}
        onChange={actions.change}
      />
      <StatusDialog
        isOpen={booked !== null}
        onClose={() => setBooked(null)}
        status={booked?.status === 'pending' ? 'info' : 'success'}
        title={booked?.status === 'pending' ? t('booking.requestedTitle') : t('booking.bookedTitle')}
        data-cy="reservations-booked-dialog"
      >
        {booked
          ? t(booked.status === 'pending' ? 'booking.requestedBody' : 'booking.bookedBody', {
              range: format.range(booked.startTime, booked.endTime),
            })
          : ''}
      </StatusDialog>
      {actions.dialogs}
    </Body>
  );
}
