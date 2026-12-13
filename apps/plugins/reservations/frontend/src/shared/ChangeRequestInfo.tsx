import { Chip } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import type { ReservationChange } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

/** The new time that waits for a manager. The booking's own time, shown next to it, stays valid until then. */
export function ChangeRequestInfo({
  change,
  timezone,
}: Readonly<{ change: ReservationChange; timezone: string | null }>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  return (
    <span
      className="rv:flex rv:flex-wrap rv:items-center rv:gap-x-2 rv:gap-y-1 rv:text-sm"
      data-cy="reservations-change-request"
    >
      {t('change.requestedTime', { range: format.range(change.startTime, change.endTime) })}
      <Chip size="sm" color="warning" className="rv:whitespace-nowrap">
        {t('status.pending')}
      </Chip>
    </span>
  );
}
