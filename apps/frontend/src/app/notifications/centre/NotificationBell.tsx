import { Badge, Button } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useNotificationsCentreUnreadCount } from '@attraccess/react-query-client';
import { Bell } from 'lucide-react';
import { NOTIFICATION_CENTRE_POLL_MS } from './notificationCentrePolling';
import { useNotificationCentreOpenState } from './useNotificationCentreOpenState';
import en from './en.json';
import de from './de.json';

interface NotificationBellProps {
  className?: string;
}

/** Opens the notification centre and shows how many of its entries are unread. */
export function NotificationBell({ className }: NotificationBellProps) {
  const { t } = useTranslations({ en, de });
  const [, setOpen] = useNotificationCentreOpenState();
  const { data } = useNotificationsCentreUnreadCount({}, undefined, {
    refetchInterval: NOTIFICATION_CENTRE_POLL_MS,
    refetchOnWindowFocus: true,
  });
  const unread = data?.count ?? 0;
  const icon = <Bell className="size-5" />;

  return (
    <Button
      variant="ghost"
      isIconOnly
      className={className}
      aria-label={unread ? t('bellLabelUnread', { count: unread }) : t('bellLabel')}
      onPress={() => setOpen(true)}
      data-cy="notification-bell"
    >
      {unread ? (
        <Badge.Anchor>
          {icon}
          <Badge
            color="accent"
            variant="primary"
            size="sm"
            className="rounded-full"
            aria-hidden
            data-cy="notification-bell-badge"
          >
            {unread > 99 ? '99+' : unread}
          </Badge>
        </Badge.Anchor>
      ) : (
        icon
      )}
    </Button>
  );
}
