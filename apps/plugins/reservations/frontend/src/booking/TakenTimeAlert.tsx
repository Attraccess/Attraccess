import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import { describeCode } from '../lib/errors';
import type { TakenTime } from '../lib/takenTime';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  taken: TakenTime;
  timezone: string;
  /** How many bookings may overlap on this resource. */
  slots?: number;
  /** The booking is running, so only the end was asked for. */
  endOnly?: boolean;
}

/** Says that somebody was faster and which free time is nearest. The form has that time selected already. */
export function TakenTimeAlert({ taken, timezone, slots, endOnly }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const { code, asked, nearest } = taken;
  const title = endOnly
    ? t('booking.endTaken', { time: format.end(asked.startTime, asked.endTime) })
    : t('booking.justTaken', { time: format.time(asked.startTime) });
  return (
    <div role="alert" data-cy="reservations-booking-taken">
      <StatusAlert status="warning" title={code === 'OVERLAP' ? title : describeCode(code, t, { slots })}>
        {nearest
          ? t('booking.nearestFree', { span: format.span(nearest.startTime, nearest.endTime) })
          : t('booking.noneNear')}
      </StatusAlert>
    </div>
  );
}
