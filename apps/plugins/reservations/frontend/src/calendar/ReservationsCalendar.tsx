import { EmptyState, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useMemo } from 'react';
import { useReservationsTranslations } from '../i18n';
import { useCalendar } from '../lib/queries';
import type { Reservation, ReservationStatus } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { useIsPhone } from '../lib/useIsPhone';
import { LoadError } from '../shared/LoadError';
import { SelectField } from '../shared/SelectField';
import { AgendaList } from './AgendaList';
import { CalendarToolbar } from './CalendarToolbar';
import { MonthGrid } from './MonthGrid';
import { ResourceRows } from './ResourceRows';
import { TimeGrid } from './TimeGrid';
import { periodOf } from './calendarPeriod';
import { periodTitle } from './periodTitle';
import { resourcesOf } from './resourcesOf';
import { useCalendarParams } from './useCalendarParams';

const STATUSES: ReservationStatus[] = [
  'pending',
  'confirmed',
  'completed',
  'cancelled',
  'rejected',
  'expired',
  'no_show',
];
const ACTIVE = new Set<ReservationStatus>(['pending', 'confirmed']);

interface Props {
  timezone: string;
  today: string;
  isManager: boolean;
}

function matchesStatus(item: Reservation, status: string): boolean {
  if (status === 'all') return true;
  if (status === 'active') return ACTIVE.has(item.status);
  return item.status === status;
}

/**
 * The reservations calendar: a day, week or month of the caller's bookings (managers: optionally of every resource they
 * manage), as a row per resource or as one calendar. Every booking opens its page.
 */
export function ReservationsCalendar({ timezone, today, isManager }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const isPhone = useIsPhone();
  const { params, update } = useCalendarParams(today, isManager);
  const period = useMemo(() => periodOf(params.view, params.date, timezone), [params.view, params.date, timezone]);
  const calendar = useCalendar(params.scope, period.from, period.to);
  const all = calendar.data?.items ?? [];
  const resources = resourcesOf(all);
  const items = all.filter(
    (item) =>
      matchesStatus(item, params.status) && (params.resource === 'all' || String(item.resourceId) === params.resource),
  );
  const showUser = params.scope === 'all';
  const view = { items, days: period.days, today, timezone, showUser };

  const renderView = () => {
    if (calendar.isError && !calendar.data) {
      return (
        <LoadError
          title={t('calendar.loadFailed')}
          error={calendar.error}
          onRetry={() => void calendar.refetch()}
          data-cy="reservations-calendar-error"
        />
      );
    }
    if (calendar.isPending) return <TableDataLoadingIndicator label={t('common.loading')} />;
    if (params.view === 'month') {
      return (
        <>
          {items.length === 0 && <EmptyState message={t('calendar.emptyPeriod')} />}
          <MonthGrid {...view} month={params.date.slice(0, 7)} onOpenDay={(date) => update({ view: 'day', date })} />
        </>
      );
    }
    if (isPhone) return <AgendaList {...view} />;
    if (items.length === 0) return <EmptyState message={t('calendar.emptyPeriod')} />;
    if (params.layout === 'single') return <TimeGrid {...view} />;
    return <ResourceRows {...view} />;
  };

  return (
    <section className="rv:flex rv:flex-col rv:gap-4" aria-label={t('calendar.title')} data-cy="reservations-calendar">
      <CalendarToolbar
        params={params}
        title={periodTitle(params.view, period.days, params.date, format.locale)}
        today={today}
        isManager={isManager}
        isPhone={isPhone}
        onChange={update}
      />
      <div className="rv:grid rv:gap-3 rv:sm:grid-cols-2 rv:lg:grid-cols-4">
        <SelectField
          label={t('calendar.filters.resource')}
          value={params.resource}
          onChange={(resource) => update({ resource })}
          options={[
            { key: 'all', label: t('calendar.filters.allResources') },
            ...resources.map((resource) => ({ key: String(resource.id), label: resource.name })),
            // A resource chosen earlier stays choosable while it has no bookings in this period.
            ...(params.resource !== 'all' && !resources.some((resource) => String(resource.id) === params.resource)
              ? [{ key: params.resource, label: t('calendar.filters.chosenResource') }]
              : []),
          ]}
          data-cy="reservations-calendar-resource"
        />
        <SelectField
          label={t('calendar.filters.status')}
          value={params.status}
          onChange={(status) => update({ status })}
          options={[
            { key: 'active', label: t('calendar.filters.active') },
            { key: 'all', label: t('calendar.filters.allStatuses') },
            ...STATUSES.map((status) => ({ key: status, label: t(`status.${status}`) })),
          ]}
          data-cy="reservations-calendar-status"
        />
      </div>
      {calendar.data?.truncated && <StatusAlert status="warning" title={t('calendar.truncated')} />}
      {renderView()}
    </section>
  );
}
