import { PageHeader, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { RotateCwIcon } from 'lucide-react';
import en from './en.json';
import de from './de.json';

interface UserLoadErrorProps {
  isRetrying: boolean;
  onRetry: () => void;
}

/** The user could not be loaded for a reason other than 404, such as an unreachable server. */
export function UserLoadError({ isRetrying, onRetry }: UserLoadErrorProps) {
  const { t } = useTranslations({ en, de });

  return (
    <div data-cy="user-load-error">
      <PageHeader title={t('loadError.title')} backTo="/users" />
      <div className="flex flex-col items-start gap-3">
        {/* The page header already carries the title; the alert only says why. */}
        <StatusAlert status="danger">{t('loadError.description')}</StatusAlert>
        <Button variant="secondary" isPending={isRetrying} onPress={onRetry} data-cy="user-details-retry-button">
          <RotateCwIcon className="w-4 h-4" />
          {t('loadError.retry')}
        </Button>
      </div>
    </div>
  );
}
