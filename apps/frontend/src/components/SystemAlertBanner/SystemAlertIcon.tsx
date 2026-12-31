import { Badge, Button } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { TriangleAlert } from 'lucide-react';
import { focusHiddenIcon, restoreSystemAlerts, useHiddenSystemAlerts } from './useHiddenSystemAlerts';
import { useOpenSystemAlerts } from './useOpenSystemAlerts';
import en from './en.json';
import de from './de.json';

interface SystemAlertIconProps {
  className?: string;
}

/** Stands in for the hidden SystemAlertBanner next to the notification bell and brings it back. */
export function SystemAlertIcon({ className = '' }: SystemAlertIconProps) {
  const { t } = useTranslations({ en, de });
  const { hasHidden, isHidden } = useHiddenSystemAlerts();
  // Nothing hidden: the banner shows the alerts itself, or this user must not ask for them (two-factor setup).
  const alerts = useOpenSystemAlerts({ enabled: hasHidden });

  if (!alerts.length || !alerts.every(isHidden)) return null;
  const color = alerts[0].severity === 'critical' ? 'danger' : 'warning';
  const icon = <TriangleAlert className="size-5" />;

  return (
    <Button
      ref={focusHiddenIcon}
      variant="ghost"
      isIconOnly
      className={`${color === 'danger' ? 'text-danger-soft-foreground' : 'text-warning-soft-foreground'} ${className}`}
      aria-label={t('show', { count: alerts.length })}
      onPress={restoreSystemAlerts}
      data-cy="system-alert-icon"
      data-severity={alerts[0].severity}
    >
      {alerts.length > 1 ? (
        <Badge.Anchor>
          {icon}
          <Badge
            color={color}
            variant="primary"
            size="sm"
            className="rounded-full"
            aria-hidden
            data-cy="system-alert-icon-badge"
          >
            {alerts.length > 99 ? '99+' : alerts.length}
          </Badge>
        </Badge.Anchor>
      ) : (
        icon
      )}
    </Button>
  );
}
