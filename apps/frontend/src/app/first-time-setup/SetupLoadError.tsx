import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

interface SetupLoadErrorProps {
  isRetrying: boolean;
  onRetry: () => void;
}

export function SetupLoadError({ isRetrying, onRetry }: Readonly<SetupLoadErrorProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-start gap-4 max-w-3xl mx-auto w-full">
      <StatusAlert status="danger" role="alert" title={t('loadFailed.title')}>
        {t('loadFailed.description')}
      </StatusAlert>
      <Button variant="primary" isPending={isRetrying} onPress={onRetry} data-cy="setup-status-retry">
        {t('loadFailed.retry')}
      </Button>
    </div>
  );
}
