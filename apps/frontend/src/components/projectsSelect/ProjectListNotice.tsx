import { Button, Spinner } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './translations/en.json';
import de from './translations/de.json';

interface ProjectListNoticeProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** What the project picker says about its list: still loading, failed to load, or nothing matches. */
export function ProjectListNotice({ isLoading, isError, onRetry }: Readonly<ProjectListNoticeProps>) {
  const { t } = useTranslations({ en, de });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 p-3 text-sm text-muted" role="status">
        <Spinner size="sm" />
        {t('loading')}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex flex-col items-center gap-2 p-3 text-sm text-muted" data-cy="projects-select-error">
        <p>{t('loadError')}</p>
        <Button size="sm" variant="secondary" onPress={onRetry}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  return (
    <p className="p-3 text-center text-sm text-muted" data-cy="projects-select-empty">
      {t('empty')}
    </p>
  );
}
