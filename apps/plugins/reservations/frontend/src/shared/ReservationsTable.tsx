import { EmptyState, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import type { ReservationAction } from '../api';
import { ChangeRequestInfo } from './ChangeRequestInfo';
import { LoadError } from './LoadError';
import { ReservationActionButtons } from './ReservationActionButtons';
import { StatusChip } from './StatusChip';

interface Props {
  items: Reservation[];
  timezone: string | null;
  ariaLabel: string;
  showUser?: boolean;
  /** The query is still loading; shows a spinner instead of the (not yet known) empty state. */
  isPending?: boolean;
  /** The query failed; shows the localised message with a retry button. */
  error?: unknown;
  onRetry?: () => void;
  onAction: (action: ReservationAction, reservation: Reservation) => void;
  onChange: (reservation: Reservation) => void;
}

/**
 * Shared bookings list; each row offers exactly the actions the API says are possible. Rows wrap
 * instead of scrolling, so every action stays reachable on a phone.
 */
export function ReservationsTable({
  items,
  timezone,
  ariaLabel,
  showUser,
  isPending,
  error,
  onRetry,
  onAction,
  onChange,
}: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);

  if (error) {
    return (
      <LoadError title={t('table.loadFailed')} error={error} onRetry={onRetry} data-cy="reservations-list-error" />
    );
  }
  if (isPending) return <TableDataLoadingIndicator label={t('common.loading')} />;
  if (items.length === 0) return <EmptyState message={t('table.empty')} />;

  return (
    <ul aria-label={ariaLabel} className="rv:flex rv:flex-col rv:divide-y rv:divide-separator">
      {items.map((item) => {
        const reason = item.status === 'rejected' ? (item.decisionReason ?? item.cancelReason) : item.cancelReason;
        return (
          <li
            key={item.id}
            className="rv:flex rv:flex-wrap rv:items-start rv:justify-between rv:gap-x-4 rv:gap-y-2 rv:py-3"
            data-cy={`reservations-row-${item.id}`}
          >
            <div className="rv:flex rv:min-w-0 rv:flex-col rv:gap-1">
              <span className="rv:flex rv:flex-wrap rv:items-center rv:gap-2">
                <Link href={`/reservations/${item.id}`} className="rv:font-medium">
                  {item.resourceName ?? `#${item.resourceId}`}
                </Link>
                <StatusChip status={item.status} />
              </span>
              <span className="rv:text-sm">{format.range(item.startTime, item.endTime)}</span>
              {item.change && <ChangeRequestInfo change={item.change} timezone={timezone} />}
              {showUser && <span className="rv:text-sm rv:text-muted">{item.userName ?? '–'}</span>}
              {reason && <span className="rv:text-sm rv:text-muted">{t('table.reason', { reason })}</span>}
            </div>
            <ReservationActionButtons reservation={item} onAction={onAction} onChange={onChange} showKeep />
          </li>
        );
      })}
    </ul>
  );
}
