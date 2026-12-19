import { Button, Chip } from '@heroui/react';
import { useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useNotificationsGetPreferences, type UserNotificationDto } from '@attraccess/react-query-client';
import { useRelativeTime } from './useRelativeTime';
import preferencesEn from '../../account/notifications/en.json';
import preferencesDe from '../../account/notifications/de.json';
import en from './en.json';
import de from './de.json';

/** Plugin category labels change only when a plugin is installed or updated. */
const PLUGIN_LABELS_STALE_MS = 5 * 60_000;

interface NotificationCentreEntryProps {
  entry: UserNotificationDto;
  /** Marks the entry read and follows its link. */
  onOpen: (entry: UserNotificationDto) => void;
}

/** One entry of the notification centre; an open system alert also shows how long and how often it failed. */
export function NotificationCentreEntry({ entry, onOpen }: NotificationCentreEntryProps) {
  const { t } = useTranslations({ en, de });
  const { t: tCategory, tExists } = useTranslations({ en: preferencesEn, de: preferencesDe });
  const relative = useRelativeTime();
  const isUnread = !entry.readAt;
  const language = useTranslationState((state) => state.language);
  // A plugin category (`plugin.<name>.<id>`) is labelled by its plugin: the preferences page reads the same query.
  const isPluginCategory = entry.category.startsWith('plugin.');
  const { data: preferences } = useNotificationsGetPreferences({}, undefined, {
    enabled: isPluginCategory,
    staleTime: PLUGIN_LABELS_STALE_MS,
  });
  const pluginLabel = preferences?.pluginCategories.find((category) => category.category === entry.category)?.label;
  const categoryKey = `categories.${entry.category}.label`;
  const category = tExists(categoryKey)
    ? tCategory(categoryKey)
    : (pluginLabel?.[language] ?? pluginLabel?.en ?? t('otherCategory'));
  // Only system alerts show their severity: other notifications (a security notice is a warning) do not.
  const isAlert = !!entry.alertKey && (entry.severity === 'warning' || entry.severity === 'critical');

  return (
    <li
      className={`flex flex-col gap-1 border-b border-separator py-3 ${isUnread ? '' : 'opacity-75'}`}
      data-cy="notification-centre-entry"
      data-unread={isUnread || undefined}
    >
      <button
        type="button"
        className="flex flex-col gap-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-md"
        onClick={() => onOpen(entry)}
      >
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {isUnread && <span className="size-2 rounded-full bg-accent" role="img" aria-label={t('unread')} />}
          <span>{category}</span>
          <span aria-hidden>·</span>
          <time dateTime={entry.updatedAt}>{relative(entry.updatedAt)}</time>
          {isAlert && (
            <Chip size="sm" color={entry.severity === 'critical' ? 'danger' : 'warning'} variant="soft">
              {t(`severity.${entry.severity}`)}
            </Chip>
          )}
          {entry.resolvedAt && (
            <Chip size="sm" color="success" variant="soft">
              {t('resolved')}
            </Chip>
          )}
        </span>
        <span className={isUnread ? 'font-semibold' : 'font-medium'}>{entry.title}</span>
        <span className="text-sm text-muted">{entry.body}</span>
      </button>
      {entry.alert && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted"
          data-cy="notification-centre-alert"
        >
          <span>
            {t('alertSince', {
              firstSeen: relative(entry.alert.firstSeenAt),
              lastSeen: relative(entry.alert.lastSeenAt),
            })}
          </span>
          <span>{t('alertOccurrences', { count: entry.alert.occurrenceCount })}</span>
          {entry.url && (
            <Button size="sm" variant="secondary" onPress={() => onOpen(entry)} data-cy="notification-centre-fix-it">
              {t('fixIt')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
