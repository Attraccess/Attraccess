import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import { maintenanceDuring } from '../lib/maintenance';
import type { MaintenanceSpan, TimeSpan } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  /** The maintenance windows the resource has from now on. */
  maintenance: MaintenanceSpan[];
  /** The time that is chosen. Nothing is shown while it is unknown or free of maintenance. */
  span: TimeSpan | null;
  timezone: string;
}

/** Maintenance never blocks a booking: it only says that the machine may not be usable at the chosen time. */
export function MaintenanceWarning({ maintenance, span, timezone }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const [window] = maintenanceDuring(maintenance, span);
  if (!window) return null;
  const from = format.dateTime(window.startTime);
  return (
    <StatusAlert status="warning" data-cy="reservations-maintenance-warning">
      {window.endTime
        ? t('booking.maintenanceUntil', { from, until: format.dateTime(window.endTime) })
        : t('booking.maintenanceOpen', { from })}
    </StatusAlert>
  );
}
