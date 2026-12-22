import { PageHeader, RoutedTabs, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { Navigate } from 'react-router-dom';
import { ReservationsApiError } from '../api';
import { ApprovalsNotice } from '../approvals/ApprovalsNotice';
import { ApprovalsTable } from '../approvals/ApprovalsTable';
import { ReservationsCalendar } from '../calendar/ReservationsCalendar';
import { IcalFeeds } from '../ical/IcalFeeds';
import { useReservationsTranslations } from '../i18n';
import { useAwaitingDecision, useIsManagerAnywhere, useMyReservations, usePluginTimezone } from '../lib/queries';
import { localDateOf, toDateKey } from '../lib/time';
import { ConfirmAttendancePrompts } from '../shared/ConfirmAttendancePrompts';
import { TimezoneHint } from '../shared/TimezoneHint';
import { useReservationActions } from '../shared/useReservationActions';

export type ReservationsTab = 'calendar' | 'approvals';

/**
 * The one reservations page: the calendar of the caller's bookings (managers can switch to every resource they manage),
 * and for managers a tab with what waits for their approval. `/reservations/approvals` opens that tab.
 */
export function ReservationsPage({ tab }: Readonly<{ tab: ReservationsTab }>) {
  const { t } = useReservationsTranslations();
  const timezone = usePluginTimezone();
  const isManager = useIsManagerAnywhere();
  const upcoming = useMyReservations('upcoming');
  const awaiting = useAwaitingDecision(isManager || tab === 'approvals');
  const actions = useReservationActions({ timezone });
  const count = awaiting.data?.length ?? 0;
  // Not while refetching: a cached 403 from before someone became a manager is no reason to send them away.
  const denied =
    awaiting.error instanceof ReservationsApiError && awaiting.error.status === 403 && !awaiting.isFetching;

  const renderTab = () => {
    if (tab === 'approvals') {
      // Someone who manages nothing (an old mail link, or no longer a manager) gets their calendar instead.
      if (denied) return <Navigate to="/reservations" replace />;
      return (
        <ApprovalsTable
          rows={awaiting.data}
          timezone={timezone}
          isLoading={awaiting.isPending}
          error={awaiting.isError ? awaiting.error : null}
          onRetry={() => void awaiting.refetch()}
          onAction={actions.ask}
        />
      );
    }
    if (timezone === null) return <TableDataLoadingIndicator label={t('common.loading')} />;
    return (
      <>
        {count > 0 && <ApprovalsNotice count={count} />}
        <ReservationsCalendar
          timezone={timezone}
          today={toDateKey(localDateOf(new Date(), timezone))}
          isManager={isManager}
        />
        <Card data-cy="reservations-feeds">
          <Card.Header>
            <Card.Title>{t('feeds.title')}</Card.Title>
          </Card.Header>
          <Card.Content>
            <IcalFeeds />
          </Card.Content>
        </Card>
      </>
    );
  };

  return (
    <div className="rv:flex rv:flex-col rv:gap-6" data-cy="reservations-page">
      <PageHeader title={t('page.title')} subtitle={t('page.subtitle')} noMargin />
      {timezone && <TimezoneHint timezone={timezone} />}
      {/* Not on the approvals: that tab is about other people's requests. Only with the plugin's zone, never the browser's. */}
      {tab === 'calendar' && timezone && (
        <ConfirmAttendancePrompts
          reservations={upcoming.data ?? []}
          timezone={timezone}
          onCancel={(reservation) => actions.ask('cancel', reservation)}
        />
      )}
      {(isManager || tab === 'approvals') && (
        <RoutedTabs
          basePath="/reservations"
          aria-label={t('page.title')}
          items={[
            { key: 'calendar', path: '', label: t('page.tabs.calendar') },
            {
              key: 'approvals',
              path: 'approvals',
              label: count > 0 ? t('page.tabs.approvalsCount', { count }) : t('page.tabs.approvals'),
            },
          ]}
          data-cy="reservations-tabs"
        />
      )}
      {renderTab()}
      {actions.dialogs}
    </div>
  );
}
