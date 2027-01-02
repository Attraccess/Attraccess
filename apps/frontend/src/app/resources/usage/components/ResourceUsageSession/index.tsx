import { HTMLAttributes, useCallback, useEffect, useMemo, useRef } from 'react';
import { Spinner } from '@heroui/react';
import { Clock } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../../../hooks/useAuth';
import { useResourceIntroducerNames } from '../../../../../hooks/useResourceIntroducerNames';
import { ActiveSessionDisplay } from '../ActiveSessionDisplay';
import { OtherUserSessionDisplay } from '../OtherUserSessionDisplay';
import { ParallelSessionsDisplay } from '../ParallelSessionsDisplay';
import { IntroductionRequiredDisplay } from '../IntroductionRequiredDisplay';
import { RetrainingStatusBanner } from '../RetrainingStatusBanner';
import { StartSessionControls } from '../StartSessionControls';
import { StartOnlyContext } from '../StartSessionControls/startOnlyContext';
import { FramedSessionContext } from '../SessionStatusCard/framedSessionContext';
import {
  useResourceUsageGetActiveSession,
  UseResourceUsageGetActiveSessionKeyFn,
  UseResourceUsageCanControlKeyFn,
  UseResourceUsageStartBlockedKeyFn,
  UseGetButtonsKeyFn,
  Resource,
  useResourceUsageCanControl,
  useFindMaintenances,
  SupervisionMode,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveUpdates } from '../../../../../utils/live-updates';
import { PROJECT_CHANGE_EVENTS, SESSION_EVENTS, SESSION_EXTENDED_EVENT } from '../../sessionEvents';
import { invalidateSwitchedRecords } from '../../invalidateSwitchedSession';
import { mySessionsQueryKey } from '../../../../resourceOverview/activeUsageSessionsBanner/mySessionsQuery';
import en from './translations/en.json';
import de from './translations/de.json';
import { MaintenanceInProgressDisplay } from './maintenance';
import { FlatSection } from '../../../../../components/flatSection';
import { RequestMaintenanceButton } from '../../../details/maintenance-management/request';
import { InstantMaintenanceButton } from '../../../details/maintenance-management/instant';
import { sessionStartOf } from '../../sessionDuration';
import { useMaintenanceNow } from '../../../../../hooks/useMaintenanceNow';
import { isMaintenanceActive } from '../../../../../utils/maintenanceState';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';

// A plugin's start-blocked answer may have changed (e.g. a booking began or ended). Only that one query depends on
// it, so it must not refetch the session state of every viewer.
const START_BLOCKED_CHANGED_EVENT = 'resource.start_blocked_changed';
// A flow was saved, switched or deleted: only the buttons of the resource's flows depend on it.
const FLOWS_CHANGED_EVENT = 'resource.flow.changed';

/**
 * Whether a read has not answered since the card mounted. A read that failed without data (refused with 403, or a
 * lasting error) counts as loading again whenever window focus or a live reconnect repeats it; a spinner then would
 * remount the card and close its open drawers. A failure from before the card mounted does not count as an answer:
 * start controls must not show while it is still unknown whether the machine is in use.
 */
function isFirstLoad(read: { isLoading: boolean; isFetchedAfterMount: boolean }): boolean {
  return read.isLoading && !read.isFetchedAfterMount;
}

type ResourceUsageSessionProps = Omit<HTMLAttributes<HTMLElement>, 'children' | 'resource'> & {
  resourceId: number;
  resource: Resource;
  insufficientBalanceDesiredAmount?: number;
  /** The resource page frames the content in its own action card. */
  headerless?: boolean;
  /**
   * Only for starting a session, as part of something else: called once the person has one, which is then not shown
   * here, and without the maintenance requests.
   */
  onOwnSession?: () => void;
};

export function ResourceUsageSession({
  resourceId,
  resource,
  insufficientBalanceDesiredAmount,
  headerless,
  onOwnSession,
  ...rest
}: ResourceUsageSessionProps) {
  const { t } = useTranslations({ en, de });
  const { hasPermission, user } = useAuth();
  const canUpdateResources = hasPermission('resources.update');
  const queryClient = useQueryClient();

  // The gate inside StartSessionControls reads this query; a session starting or ending can change its answer too.
  const invalidateStartBlocked = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: UseResourceUsageStartBlockedKeyFn({ path: { resourceId } }) });
  }, [queryClient, resourceId]);

  const invalidateSessionQueries = useCallback(() => {
    // Only this resource: the dashboard renders one of these per pinned resource.
    queryClient.invalidateQueries({ queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }) });
    queryClient.invalidateQueries({ queryKey: UseResourceUsageCanControlKeyFn({ path: { resourceId } }) });
    // The dashboard's "My sessions" list; refetched only while it is shown.
    queryClient.invalidateQueries({ queryKey: mySessionsQueryKey(), exact: true });
    invalidateStartBlocked();
  }, [queryClient, resourceId, invalidateStartBlocked]);

  // A moved automatic end shows only in the session itself and in "My sessions".
  const invalidateSessionDeadline = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }) });
    queryClient.invalidateQueries({ queryKey: mySessionsQueryKey(), exact: true });
  }, [queryClient, resourceId]);

  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (data: { eventType?: string; inUse?: boolean }) => {
      if (data.eventType === START_BLOCKED_CHANGED_EVENT) {
        invalidateStartBlocked();
      } else if (data.eventType === FLOWS_CHANGED_EVENT) {
        void queryClient.invalidateQueries({ queryKey: UseGetButtonsKeyFn({ path: { resourceId } }) });
      } else if (data.eventType === SESSION_EXTENDED_EVENT) {
        invalidateSessionDeadline();
      } else if (data.eventType && SESSION_EVENTS.has(data.eventType)) {
        invalidateSessionQueries();
        if (PROJECT_CHANGE_EVENTS.has(data.eventType)) void invalidateSwitchedRecords(queryClient, resourceId);
      }
    },
  });

  const accessRead = useResourceUsageCanControl({ path: { resourceId } }, undefined);
  const access = accessRead.data;

  const { data: introducers, isLoading: isLoadingIntroducers } = useResourceIntroducerNames(resourceId);

  const activeSessionRead = useResourceUsageGetActiveSession({ path: { resourceId } }, undefined);
  const activeSessionResponse = activeSessionRead.data;

  const activeSession = useMemo(() => activeSessionResponse?.usage, [activeSessionResponse]);

  const maxParallelSessions = activeSessionResponse?.maxParallelSessions ?? resource.maxParallelSessions ?? 1;
  const activeSessions = useMemo(
    () => activeSessionResponse?.usages ?? (activeSessionResponse?.usage ? [activeSessionResponse.usage] : []),
    [activeSessionResponse],
  );
  const mySession = useMemo(
    () => activeSessions.find((usage) => !!user && usage.userId === user.id),
    [activeSessions, user],
  );
  const reportOwnSession = useRef(onOwnSession);
  reportOwnSession.current = onOwnSession;
  const hasOwnSession = !!mySession;
  useEffect(() => {
    if (hasOwnSession) reportOwnSession.current?.();
  }, [hasOwnSession]);
  const otherSessions = useMemo(
    () => activeSessions.filter((usage) => usage !== mySession),
    [activeSessions, mySession],
  );
  const activeSessionCount = activeSessionResponse?.activeSessionCount ?? activeSessions.length;
  // A limit lowered to 1 while several sessions run still lists them all, so each one can be stopped.
  const isParallel = maxParallelSessions > 1 || activeSessionCount > 1;

  // Upcoming ones too, so the start controls give way to the maintenance notice the moment one starts.
  // Without the module nothing is under maintenance and nothing is asked. A license that cannot be read keeps the
  // read, and the API decides.
  const maintenanceLicense = useModuleLicense('maintenance').status;
  const hasMaintenance = maintenanceLicense === 'licensed' || maintenanceLicense === 'unknown';
  const maintenancesRead = useFindMaintenances(
    { path: { resourceId }, query: { includeActive: true, includeUpcoming: true, includePast: false } },
    undefined,
    { enabled: hasMaintenance },
  );
  const maintenances = hasMaintenance ? maintenancesRead.data : undefined;
  const now = useMaintenanceNow(maintenances?.data);
  const isUnderMaintenance = (maintenances?.data ?? []).some((maintenance) => isMaintenanceActive(maintenance, now));

  // Wait for the maintenance read too, so start controls never flash up on a resource under maintenance.
  const isLoading =
    isFirstLoad(activeSessionRead) ||
    isFirstLoad(accessRead) ||
    isLoadingIntroducers ||
    maintenanceLicense === 'loading' ||
    (hasMaintenance && isFirstLoad(maintenancesRead));

  const isIntroducer = useMemo(() => {
    return introducers?.some((introducer) => introducer.userId === user?.id);
  }, [introducers, user]);

  const canStartSession = canUpdateResources || access?.canControl || isIntroducer;

  // A not-introduced user may still start via a supervisor when the resource allows it.
  // The stricter supervision_required case is decided inside StartSessionControls, so that every
  // call site of those controls gets it — including the maintenance view (ATT-815).
  const supervisionEnabled =
    resource.supervisionMode === SupervisionMode.SUPERVISION_ALLOWED ||
    resource.supervisionMode === SupervisionMode.SUPERVISION_REQUIRED;

  const renderStartArea = () => {
    if (!canStartSession && !supervisionEnabled) {
      return <IntroductionRequiredDisplay resourceId={resourceId} />;
    }

    if (isUnderMaintenance) {
      return (
        <>
          {!canStartSession && <IntroductionRequiredDisplay resourceId={resourceId} />}
          <MaintenanceInProgressDisplay resourceId={resourceId} now={now} />
        </>
      );
    }

    return (
      <>
        {!canStartSession && <IntroductionRequiredDisplay resourceId={resourceId} />}
        <StartSessionControls
          resourceId={resourceId}
          insufficientBalanceDesiredAmount={insufficientBalanceDesiredAmount}
          requiresSupervision={!canStartSession}
        />
      </>
    );
  };

  const renderContent = () => {
    if (isLoading || (onOwnSession && hasOwnSession)) {
      return (
        <div className="flex justify-center py-4">
          <Spinner color="accent" />
        </div>
      );
    }

    if (isParallel) {
      const isFull = activeSessionCount >= maxParallelSessions;
      return (
        <>
          {mySession && (
            <ActiveSessionDisplay
              resourceId={resourceId}
              usageId={mySession.id}
              startTime={sessionStartOf(mySession)}
            />
          )}
          {(otherSessions.length > 0 || isFull) && (
            <ParallelSessionsDisplay
              resourceId={resourceId}
              usages={otherSessions}
              activeSessionCount={activeSessionCount}
              maxParallelSessions={maxParallelSessions}
            />
          )}
          {mySession || isFull
            ? !canStartSession && <IntroductionRequiredDisplay resourceId={resourceId} />
            : renderStartArea()}
        </>
      );
    }

    if (activeSession) {
      if (activeSession.userId === user?.id) {
        return (
          <>
            <ActiveSessionDisplay
              resourceId={resourceId}
              usageId={activeSession.id}
              startTime={sessionStartOf(activeSession)}
            />
            {!canStartSession && <IntroductionRequiredDisplay resourceId={resourceId} />}
          </>
        );
      } else {
        return (
          <>
            <OtherUserSessionDisplay resourceId={resourceId} />
            {!canStartSession && <IntroductionRequiredDisplay resourceId={resourceId} />}
          </>
        );
      }
    }

    return renderStartArea();
  };

  return (
    <FlatSection
      icon={<Clock className="w-4 h-4" />}
      title={t('title.' + resource.type)}
      headerless={headerless}
      {...rest}
    >
      <div className={headerless ? 'space-y-3' : 'space-y-4'}>
        <FramedSessionContext.Provider value={!!headerless}>
          <RetrainingStatusBanner resourceId={resourceId} />
          <StartOnlyContext.Provider value={!!onOwnSession}>{renderContent()}</StartOnlyContext.Provider>
          {!isLoading && !isUnderMaintenance && !onOwnSession && (
            <div className="flex justify-end gap-2">
              <RequestMaintenanceButton resourceId={resourceId} />
              <InstantMaintenanceButton resourceId={resourceId} />
            </div>
          )}
        </FramedSessionContext.Provider>
      </div>
    </FlatSection>
  );
}
