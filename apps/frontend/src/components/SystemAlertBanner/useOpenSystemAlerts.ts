import { useMemo } from 'react';
import { useSystemAlertsListOpen } from '@attraccess/react-query-client';
import { NOTIFICATION_CENTRE_POLL_MS } from '../../app/notifications/centre/notificationCentrePolling';

/** The open system alerts, critical ones first: shared by SystemAlertBanner and SystemAlertIcon. */
export function useOpenSystemAlerts({ enabled = true }: { enabled?: boolean } = {}) {
  const { data } = useSystemAlertsListOpen({}, undefined, {
    enabled,
    refetchInterval: NOTIFICATION_CENTRE_POLL_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });

  return useMemo(
    () => [...(data ?? [])].sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical')),
    [data],
  );
}
