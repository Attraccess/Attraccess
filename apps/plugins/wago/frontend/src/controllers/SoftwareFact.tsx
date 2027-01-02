import { ProgressBar } from '@heroui/react';
import type { ControllerSoftware } from '../../../shared/management';
import { useWagoTranslations } from '../i18n';

/** The "Software" row: the version and whether it is current, being updated or failed to update. */
export function SoftwareFact({ software }: { software: ControllerSoftware }) {
  const { t } = useWagoTranslations();
  const unknown = t('management.software.unknown');
  const running = software.running ?? unknown;
  const updating = software.state === 'updating';
  const value = updating
    ? t('management.software.updating', {
        from: software.from ?? running,
        to: software.to ?? software.desired ?? unknown,
      })
    : software.failure && !software.failure.restored
      ? // Which version runs is not confirmed, so none is named.
        t('management.failure.title')
      : software.state === 'current'
        ? t('management.software.upToDate', { version: running })
        : software.state === 'failed' && software.running
          ? t('management.software.failed', { version: running })
          : running;
  return (
    <div>
      <dt className="wg:text-sm wg:text-muted">{t('management.software.label')}</dt>
      <dd className="wg:space-y-2">
        <span>{value}</span>
        {updating && (
          <>
            <ProgressBar isIndeterminate aria-label={value} size="sm">
              <ProgressBar.Track>
                <ProgressBar.Fill />
              </ProgressBar.Track>
            </ProgressBar>
            <p className="wg:text-sm wg:text-muted">{t('management.software.updatingHint')}</p>
          </>
        )}
      </dd>
    </div>
  );
}
