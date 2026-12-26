import { Button, PageHeader, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { DEVICES_PATH } from '../shared/devicePaths';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplaceUnavailableProps {
  isLoading: boolean;
  /** The MQTT device was deleted. */
  isGone: boolean;
  isRetrying: boolean;
  onRetry: () => void;
}

/** What the replace page shows while there is no MQTT device to replace. */
export function ReplaceUnavailable({ isLoading, isGone, isRetrying, onRetry }: ReplaceUnavailableProps) {
  const { t } = useReplaceTranslations();
  return (
    <div>
      <PageHeader title={t('page.fallbackTitle')} backTo={DEVICES_PATH} />
      {isLoading ? (
        <TableDataLoadingIndicator />
      ) : (
        <StatusAlert
          status={isGone ? 'warning' : 'danger'}
          role="alert"
          title={t(isGone ? 'page.notFound' : 'page.loadError')}
        >
          {isGone ? undefined : (
            <Button size="sm" variant="secondary" isPending={isRetrying} onPress={onRetry}>
              {t('page.retry')}
            </Button>
          )}
        </StatusAlert>
      )}
    </div>
  );
}
