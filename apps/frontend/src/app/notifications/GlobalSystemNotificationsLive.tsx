// Global in-app toasts for live system notifications
// FEATURE: System notification preferences
import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../components/toastProvider';
import { useAuth } from '../../hooks/useAuth';
import { SystemNotificationLiveEvent, useSystemNotificationsLive } from './useSystemNotificationsLive';
import en from './toast.en.json';
import de from './toast.de.json';

interface Props {
  enabled?: boolean;
}

export function GlobalSystemNotificationsLive({ enabled = true }: Props) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToastMessage();

  const isEnabled = enabled && Boolean(user);

  const handleNotification = useCallback(
    (notification: SystemNotificationLiveEvent) => {
      // Only a system alert shows its severity (warning or error toast); every other notification stays an info toast,
      // even one sent as a warning (a session takeover, a used recovery code, a plugin warning).
      const isSystemAlert = notification.category === 'system_alerts';
      const show = !isSystemAlert
        ? toast.info
        : notification.severity === 'critical'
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
                label: t('open'),
                onClick: () => navigate(notification.url as string),
              },
            }
          : {}),
      });
    },
    [navigate, t, toast],
  );

  useSystemNotificationsLive({
    onNotification: handleNotification,
    enabled: isEnabled,
  });

  return null;
}
