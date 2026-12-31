import { Alert, AlertContent, AlertDescription, AlertTitle, Button, CloseButton } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { setNotificationCentreOpen } from '../../app/notifications/centre/useNotificationCentreOpenState';
import { handOverFocus, hideSystemAlerts, useHiddenSystemAlerts } from './useHiddenSystemAlerts';
import { useOpenSystemAlerts } from './useOpenSystemAlerts';
import en from './en.json';
import de from './de.json';

/**
 * Shows open system alerts to the people who can fix them, on every page, until the failure is resolved. With several
 * alerts it shows the most important one and points to the notification centre for the rest. Hiding it leaves only the
 * SystemAlertIcon, until the next reload or until an alert opens that was not hidden; that one is then shown.
 */
export function SystemAlertBanner() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const alerts = useOpenSystemAlerts();
  const { isHidden } = useHiddenSystemAlerts();

  const first = alerts.find((alert) => !isHidden(alert));
  if (!first) return null;
  const otherCount = alerts.length - 1;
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
      {/* Names of servers and providers can be one long word: it must wrap, not push the X off a phone's screen. */}
      <AlertContent className="min-w-0 wrap-anywhere">
        <AlertTitle>{first.title}</AlertTitle>
        <AlertDescription>
          {/* On a phone the banner sits above every page: two lines of the body are enough there. */}
          <span className="line-clamp-2 sm:line-clamp-none">{first.body}</span>
          {first.detail && <span className="block text-xs">{t('detail', { detail: first.detail })}</span>}
          {otherCount > 0 && <span className="block">{t('more', { count: otherCount })}</span>}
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
          {otherCount > 0 && (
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
      {/* The invisible ::before makes the touch target 44 px. */}
      <CloseButton
        ref={handOverFocus}
        className="before:absolute before:-inset-2.5 before:content-['']"
        aria-label={t('hide')}
        onPress={() => hideSystemAlerts(alerts)}
        data-cy="system-alert-hide"
      />
    </Alert>
  );
}
