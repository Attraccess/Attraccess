import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFindMaintenances, useResourceUsageGetActiveSession } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { useMemo } from 'react';
import { isForbiddenError } from '../../../../api/isForbiddenError';
import { useMaintenanceNow } from '../../../../hooks/useMaintenanceNow';
import { isMaintenanceActive } from '../../../../utils/maintenanceState';

import en from './en.json';
import de from './de.json';

interface Props {
  resourceId: number;
}

export function StatusChip(props: Readonly<Props>) {
  const { resourceId } = props;

  const { t } = useTranslations({ de, en });

  const {
    data: session,
    error: sessionError,
    isPending: isSessionPending,
  } = useResourceUsageGetActiveSession({ path: { resourceId } });
  // Upcoming ones too, so the chip turns to "In Maintenance" the moment one starts, without a refetch.
  const { data: maintenances, isPending: isMaintenancePending } = useFindMaintenances({
    path: { resourceId },
    query: { includeActive: true, includeUpcoming: true, includePast: false },
  });
  const now = useMaintenanceNow(maintenances?.data);

  const maxSessions = session?.maxParallelSessions ?? 1;
  const sessionCount = session?.activeSessionCount ?? (session?.usage ? 1 : 0);

  const isUnderMaintenance = useMemo(
    () => (maintenances?.data ?? []).some((maintenance) => isMaintenanceActive(maintenance, now)),
    [maintenances, now],
  );

  // Wait for both reads: showing "Available" first would be a guess, wrong for a resource under maintenance and,
  // in "introduced only" mode, one that disappears a moment later.
  if (isSessionPending || isMaintenancePending) {
    return null;
  }

  // In "introduced only" activity visibility, the session read answers 403 to viewers who may not see activity
  // on this resource. That is an answer, not a failure: show no activity status rather than a wrong one.
  // Maintenance is not activity data, so it still shows.
  if (isForbiddenError(sessionError)) {
    return isUnderMaintenance ? <Chip color="warning">{t('status.maintenance')}</Chip> : null;
  }

  // In-use takes priority over maintenance to mirror the resource details view.
  if (sessionCount > 0) {
    if (maxSessions <= 1) {
      return <Chip color="danger">{t('status.inUse')}</Chip>;
    }
    if (sessionCount >= maxSessions) {
      return <Chip color="danger">{t('status.full')}</Chip>;
    }
    return <Chip color="warning">{t('status.inUseCount', { count: sessionCount, max: maxSessions })}</Chip>;
  }

  if (isUnderMaintenance) {
    return <Chip color="warning">{t('status.maintenance')}</Chip>;
  }

  return <Chip color="success">{t('status.available')}</Chip>;
}
