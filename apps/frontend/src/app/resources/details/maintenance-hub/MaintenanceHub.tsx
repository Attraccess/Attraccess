import { useParams, useNavigate } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { Alert, AlertContent, AlertTitle, Button, Spinner } from '@heroui/react';
import { PlusIcon, ArrowLeft, CalendarClockIcon } from 'lucide-react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  MaintenanceSortField,
  ResourceMaintenance,
  ResourceType,
  SortDirection,
  useCanManageMaintenance,
  useFindMaintenanceSchedules,
  useFindMaintenances,
  useGetOneResourceById,
} from '@attraccess/react-query-client';
import { useNow } from '../../../../hooks/useNow';
import { isMaintenanceActive, isMaintenanceUpcoming } from '../../../../utils/maintenanceState';
import { StatStrip } from './stat-strip';
import { SchedulesTab } from './schedules-tab';
import { RequestsSection } from './requests-section';
import { LiveSection } from './live-section';
import { UpcomingSection } from './upcoming-section';
import { HistorySection } from './history-section';
import { ScheduleFormDrawer } from './schedule-form-drawer';
import { ResourceMaintenanceUpsertModal } from '../maintenance-management/upsert';
import de from './de.json';
import en from './en.json';

/** Enough for every unfinished maintenance of one resource, and the recent history. */
const HUB_PAGE_SIZE = 100;

/** The maintenance of one resource. Mount it only when the license includes `maintenance`. */
export function MaintenanceHub() {
  const { id } = useParams<{ id: string }>();
  const resourceId = parseInt(id || '', 10);
  const navigate = useNavigate();
  const { t } = useTranslations({ de, en });

  const now = useNow();

  const {
    data: resource,
    isLoading: isLoadingResource,
    error: resourceError,
  } = useGetOneResourceById({ path: { id: resourceId } });

  const { data: permissions, isLoading: isLoadingPerms } = useCanManageMaintenance({ path: { resourceId } });

  // Refetched now and then, so the progress of the schedules stays current while the page is open.
  const {
    data: schedules,
    isFetching: isFetchingSchedules,
    errorUpdateCount: schedulesErrors,
    refetch: refetchSchedules,
  } = useFindMaintenanceSchedules({ path: { resourceId } }, undefined, { refetchInterval: 60_000 });

  // Unfinished and finished maintenances are read separately, so a long history can never push a running
  // maintenance (and its Mark as done button) off the page.
  const {
    data: openEnvelope,
    isFetching: isFetchingOpen,
    errorUpdateCount: openErrors,
    refetch: refetchOpen,
  } = useFindMaintenances(
    {
      path: { resourceId },
      query: { includeActive: true, includeUpcoming: true, includePast: false, limit: HUB_PAGE_SIZE },
    },
    undefined,
    { refetchInterval: 10_000 },
  );
  const {
    data: pastEnvelope,
    isFetching: isFetchingPast,
    errorUpdateCount: pastErrors,
    refetch: refetchPast,
  } = useFindMaintenances(
    {
      path: { resourceId },
      query: {
        includeActive: false,
        includeUpcoming: false,
        includePast: true,
        limit: HUB_PAGE_SIZE,
        sortBy: MaintenanceSortField.START_TIME,
        sortDirection: SortDirection.DESC,
      },
    },
    undefined,
    { refetchInterval: 10_000 },
  );
  const maintenances = useMemo(
    () => [...(openEnvelope?.data ?? []), ...(pastEnvelope?.data ?? [])],
    [openEnvelope, pastEnvelope],
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerScheduleId, setDrawerScheduleId] = useState<number | undefined>(undefined);

  const openCreateDrawer = () => {
    setDrawerScheduleId(undefined);
    setDrawerOpen(true);
  };
  const openEditDrawer = (id: number) => {
    setDrawerScheduleId(id);
    setDrawerOpen(true);
  };
  const closeDrawer = () => setDrawerOpen(false);

  const partitioned = useMemo(() => {
    const live: ResourceMaintenance[] = [];
    const upcoming: ResourceMaintenance[] = [];
    const past: ResourceMaintenance[] = [];
    for (const m of maintenances) {
      // Only finishing ends a maintenance; its expected end does not.
      if (isMaintenanceActive(m, now)) live.push(m);
      else if (isMaintenanceUpcoming(m, now)) upcoming.push(m);
      else past.push(m);
    }
    upcoming.sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime));
    past.sort((a, b) => +new Date(b.startTime) - +new Date(a.startTime));
    return { live, upcoming, past };
  }, [maintenances, now]);

  if (isLoadingResource || isLoadingPerms) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  if (resourceError || !resource) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center">
        <p className="text-default-600 mb-4">{t('errors.resourceNotFound')}</p>
        <Button variant="ghost" onPress={() => navigate('/resources')}>
          <ArrowLeft className="w-4 h-4" />
          {t('errors.backToResources')}
        </Button>
      </div>
    );
  }

  if (!permissions?.canManage) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center">
        <p className="text-default-600 mb-4">{t('errors.forbidden')}</p>
        <Button variant="ghost" onPress={() => navigate(`/resources/${resourceId}`)}>
          <ArrowLeft className="w-4 h-4" />
          {t('actions.backToResource')}
        </Button>
      </div>
    );
  }

  // A section shows once its data is here: without it, it must not claim that nothing is active or planned. One failed
  // query does not hide the others, above all not a running maintenance with its Mark as done button.
  const missing = [
    { data: openEnvelope, errors: openErrors, isFetching: isFetchingOpen, refetch: refetchOpen },
    { data: pastEnvelope, errors: pastErrors, isFetching: isFetchingPast, refetch: refetchPast },
    { data: schedules, errors: schedulesErrors, isFetching: isFetchingSchedules, refetch: refetchSchedules },
  ].filter((query) => !query.data);
  // Polling starts a failed query over as loading. The error stays until data arrives instead of flickering.
  const failed = missing.filter((query) => query.errors > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
        <ResourceMaintenanceUpsertModal resourceId={resourceId}>
          {(open) => (
            <Button variant="primary" onPress={open} className="w-full sm:w-auto">
              <PlusIcon className="w-4 h-4" />
              {t('activity.actions.create')}
            </Button>
          )}
        </ResourceMaintenanceUpsertModal>
        <Button variant="ghost" onPress={openCreateDrawer} className="w-full sm:w-auto">
          <CalendarClockIcon className="w-4 h-4" />
          {t('actions.newSchedule')}
        </Button>
      </div>

      {failed.length > 0 ? (
        <Alert status="danger" role="alert">
          <AlertStatusIcon status="danger" />
          <AlertContent>
            <AlertTitle>{t('errors.loadFailed')}</AlertTitle>
            <Button
              className="mt-3"
              variant="secondary"
              isPending={failed.some((query) => query.isFetching)}
              onPress={() => failed.forEach((query) => void query.refetch())}
            >
              {t('errors.retry')}
            </Button>
          </AlertContent>
        </Alert>
      ) : missing.length > 0 ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : null}

      {schedules && openEnvelope && pastEnvelope ? (
        <StatStrip schedules={schedules} maintenances={maintenances} now={now} />
      ) : null}
      {openEnvelope ? <LiveSection resourceId={resourceId} liveMaintenances={partitioned.live} now={now} /> : null}
      <RequestsSection resourceId={resourceId} />
      {openEnvelope ? <UpcomingSection upcomingMaintenances={partitioned.upcoming} /> : null}
      {schedules ? (
        <SchedulesTab
          resourceId={resourceId}
          schedules={schedules}
          onCreate={openCreateDrawer}
          onEdit={openEditDrawer}
        />
      ) : null}
      {pastEnvelope ? <HistorySection pastMaintenances={partitioned.past} /> : null}

      <ScheduleFormDrawer
        resourceId={resourceId}
        supportsOperatingDuration={resource.type === ResourceType.MACHINE}
        scheduleId={drawerScheduleId}
        isOpen={drawerOpen}
        onClose={closeDrawer}
      />
    </div>
  );
}
