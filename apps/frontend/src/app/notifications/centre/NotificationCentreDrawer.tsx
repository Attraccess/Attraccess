import {
  Button,
  DrawerBody,
  DrawerCloseTrigger,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  Spinner,
} from '@heroui/react';
import { StandardDrawer, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  useNotificationsCentreMarkAllRead,
  useNotificationsCentreMarkRead,
  useNotificationsCentreUnreadCount,
  useNotificationsCentreUnreadCountKey,
  useNotificationsListCentreInfinite,
  useNotificationsListCentreKey,
  type UserNotificationDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { NotificationCentreEntry } from './NotificationCentreEntry';
import { useNotificationCentreOpenState } from './useNotificationCentreOpenState';
import en from './en.json';
import de from './de.json';

const PAGE_SIZE = 20;

/** The notification centre: every notification of the signed-in user, open system alerts first. */
export function NotificationCentreDrawer() {
  const { t } = useTranslations({ en, de });
  const [isOpen, setOpen] = useNotificationCentreOpenState();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useNotificationsListCentreInfinite({ query: { limit: PAGE_SIZE } }, undefined, { enabled: isOpen });
  // The bell's query: it counts every unread entry, not only those of the pages loaded so far.
  const { data: unread } = useNotificationsCentreUnreadCount();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [useNotificationsListCentreKey] });
    queryClient.invalidateQueries({ queryKey: [useNotificationsCentreUnreadCountKey] });
  };
  const markRead = useNotificationsCentreMarkRead(undefined, { onSettled: refresh });
  const markAllRead = useNotificationsCentreMarkAllRead(undefined, { onSettled: refresh });
  const entries = list.data?.pages.flatMap((page) => page.data) ?? [];
  const hasUnread = (unread?.count ?? 0) > 0;

  const open = (entry: UserNotificationDto) => {
    if (!entry.readAt) markRead.mutate({ path: { id: entry.id } });
    if (entry.url) {
      setOpen(false);
      navigate(entry.url);
    }
  };

  return (
    <StandardDrawer
      isOpen={isOpen}
      onOpenChange={setOpen}
      contentProps={{ placement: 'right' }}
      dialogProps={{
        className: 'w-[28rem] max-w-full',
        // Spread: object literals do not accept data attributes as plain keys.
        ...{ 'data-cy': 'notification-centre' },
      }}
    >
      <DrawerCloseTrigger aria-label={t('close')} />
      <DrawerHeader>
        <DrawerHeading>{t('title')}</DrawerHeading>
      </DrawerHeader>
      <DrawerBody>
        {list.isLoading ? (
          <div className="flex justify-center py-8">
            <Spinner aria-label={t('loading')} />
          </div>
        ) : list.isError ? (
          <StatusAlert status="danger" title={t('loadError')} data-cy="notification-centre-load-error">
            <Button size="sm" variant="secondary" isPending={list.isFetching} onPress={() => void list.refetch()}>
              {t('retry')}
            </Button>
          </StatusAlert>
        ) : entries.length === 0 ? (
          <div className="py-8 text-center" data-cy="notification-centre-empty">
            <p className="font-medium">{t('empty')}</p>
            <p className="text-sm text-muted">{t('emptyDescription')}</p>
          </div>
        ) : (
          <ul aria-label={t('title')}>
            {entries.map((entry) => (
              <NotificationCentreEntry key={entry.id} entry={entry} onOpen={open} />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button
            variant="ghost"
            className="mt-2 self-center"
            isPending={list.isFetchingNextPage}
            onPress={() => list.fetchNextPage()}
          >
            {t('loadMore')}
          </Button>
        )}
      </DrawerBody>
      <DrawerFooter>
        <Button
          variant="secondary"
          isDisabled={!hasUnread}
          isPending={markAllRead.isPending}
          onPress={() => markAllRead.mutate({})}
          data-cy="notification-centre-mark-all-read"
        >
          {t('markAllRead')}
        </Button>
        <Button variant="ghost" slot="close">
          {t('close')}
        </Button>
      </DrawerFooter>
    </StandardDrawer>
  );
}
