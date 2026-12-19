import { Button, Drawer, Spinner } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  useNotificationsCentreMarkAllRead,
  useNotificationsCentreMarkRead,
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
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [useNotificationsListCentreKey] });
    queryClient.invalidateQueries({ queryKey: [useNotificationsCentreUnreadCountKey] });
  };
  const markRead = useNotificationsCentreMarkRead(undefined, { onSettled: refresh });
  const markAllRead = useNotificationsCentreMarkAllRead(undefined, { onSettled: refresh });
  const entries = list.data?.pages.flatMap((page) => page.data) ?? [];
  const hasUnread = entries.some((entry) => !entry.readAt);

  const open = (entry: UserNotificationDto) => {
    if (!entry.readAt) markRead.mutate({ path: { id: entry.id } });
    if (entry.url) {
      setOpen(false);
      navigate(entry.url);
    }
  };

  return (
    <Drawer isOpen={isOpen} onOpenChange={setOpen}>
      <Drawer.Backdrop>
        <Drawer.Content placement="right">
          <Drawer.Dialog className="w-full max-w-md" data-cy="notification-centre">
            <Drawer.CloseTrigger />
            <Drawer.Header>
              <Drawer.Heading>{t('title')}</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>
              {list.isLoading ? (
                <div className="flex justify-center py-8">
                  <Spinner aria-label={t('title')} />
                </div>
              ) : list.isError ? (
                <p className="py-8 text-center text-sm text-danger">{t('loadError')}</p>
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
            </Drawer.Body>
            <Drawer.Footer>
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
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
