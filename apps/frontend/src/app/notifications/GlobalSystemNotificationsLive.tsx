// Global in-app toasts for live system notifications
// FEATURE: System notification preferences
import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../components/toastProvider';
import { useAuth } from '../../hooks/useAuth';
import { SystemNotificationLiveEvent, useSystemNotificationsLive } from './useSystemNotificationsLive';

interface Props {
  enabled?: boolean;
}

export function GlobalSystemNotificationsLive({ enabled = true }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToastMessage();

  const isEnabled = enabled && Boolean(user);

  const handleNotification = useCallback(
    (notification: SystemNotificationLiveEvent) => {
      // A system alert is shown as what it is; every other notification stays an info toast.
      const show =
        notification.severity === 'critical'
          ? toast.error
          : notification.severity === 'warning'
            ? toast.warning
            : toast.info;
      show({
        title: notification.title,
        description: notification.body,
        duration: 5000,
        ...(notification.url
          ? {
              action: {
                label: 'Open',
                onClick: () => navigate(notification.url as string),
              },
            }
          : {}),
      });
    },
    [navigate, toast],
  );

  useSystemNotificationsLive({
    onNotification: handleNotification,
    enabled: isEnabled,
  });

  return null;
}
