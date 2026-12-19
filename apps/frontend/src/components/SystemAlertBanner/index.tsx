import { Alert, AlertContent, AlertDescription, AlertTitle, Button } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useSystemAlertsListOpen } from '@attraccess/react-query-client';
import { useNavigate } from 'react-router-dom';
import { NOTIFICATION_CENTRE_POLL_MS } from '../../app/notifications/centre/notificationCentrePolling';
import { setNotificationCentreOpen } from '../../app/notifications/centre/useNotificationCentreOpenState';
import en from './en.json';
import de from './de.json';

/**
 * Shows open system alerts to the people who can fix them, on every page, until the failure is resolved: it cannot be
 * dismissed. With several alerts it shows the most important one and points to the notification centre for the rest.
 */
export function SystemAlertBanner() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { data: alerts } = useSystemAlertsListOpen({}, undefined, {
    refetchInterval: NOTIFICATION_CENTRE_POLL_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const [first, ...others] = [...(alerts ?? [])].sort(
    (a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'),
  );
  if (!first) return null;
  const status = first.severity === 'critical' ? 'danger' : 'warning';

  return (
    <Alert
      status={status}
      role="status"
      className={`rounded-none border-b shadow-none ${status === 'danger' ? 'border-danger/40 bg-danger-soft' : 'border-warning/40 bg-warning-soft'}`}
      data-cy="system-alert-banner"
      data-severity={first.severity}
    >
      <AlertStatusIcon status={status} />
      <AlertContent>
        <AlertTitle>{first.title}</AlertTitle>
        <AlertDescription>
          {/* On a phone the banner sits above every page: two lines of the body are enough there. */}
          <span className="line-clamp-2 sm:line-clamp-none">{first.body}</span>
          {first.detail && <span className="block text-xs">{t('detail', { detail: first.detail })}</span>}
          {others.length > 0 && <span className="block">{t('more', { count: others.length })}</span>}
        </AlertDescription>
        <div className="flex flex-wrap gap-2">
          {first.link && (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => navigate(first.link as string)}
              data-cy="system-alert-fix-it"
            >
              {t('fixIt')}
            </Button>
          )}
          {others.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onPress={() => setNotificationCentreOpen(true)}
              data-cy="system-alert-show-all"
            >
              {t('showAll')}
            </Button>
          )}
        </div>
      </AlertContent>
    </Alert>
  );
}
