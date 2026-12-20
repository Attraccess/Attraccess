import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useNotificationsCentreUnreadCountKey,
  useNotificationsListCentreKey,
  useSystemAlertsListOpenKey,
} from '@attraccess/react-query-client';
import { useLiveUpdates } from '../../../utils/live-updates';
import type { LivePayloads } from '../../../utils/live-updates/types';

interface NotificationCentreLiveProps {
  enabled: boolean;
}

/** Refreshes the bell, the centre and the system alert banner when the server says the user's notifications changed. */
export function NotificationCentreLive({ enabled }: NotificationCentreLiveProps) {
  const queryClient = useQueryClient();
  const onUpdate = useCallback(
    (event: LivePayloads['notification-centre']) => {
      queryClient.invalidateQueries({ queryKey: [useNotificationsListCentreKey] });
      queryClient.invalidateQueries({ queryKey: [useNotificationsCentreUnreadCountKey] });
      if (event.reason === 'alerts') queryClient.invalidateQueries({ queryKey: [useSystemAlertsListOpenKey] });
    },
    [queryClient],
  );

  useLiveUpdates({ topic: 'notification-centre', onUpdate, enabled });
  return null;
}
