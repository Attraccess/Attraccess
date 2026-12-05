import { Spinner } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './translations/en.json';
import de from './translations/de.json';

export type ProjectListNoticeProps =
  | { status: 'loading' | 'empty' }
  | {
      status: 'error';
      /** True while the failed request runs again. */
      isRetrying: boolean;
      onRetry: () => void;
    };

/** What the project picker says about its list: still loading, failed to load, or nothing matches. */
export function ProjectListNotice(props: Readonly<ProjectListNoticeProps>) {
  const { t } = useTranslations({ en, de });

  if (props.status === 'loading') {
    return (
      <div className="flex items-center justify-center gap-2 p-3 text-sm text-muted" role="status">
        <Spinner size="sm" aria-hidden />
        {t('loading')}
      </div>
    );
  }
  if (props.status === 'error') {
    // Outside the list's options, so the button is announced and reachable as a button.
    return (
      <div className="flex flex-col items-center gap-2 p-3 text-sm text-muted" data-cy="projects-select-error">
        <p role="alert">{t('loadError')}</p>
        <Button size="sm" variant="secondary" isPending={props.isRetrying} onPress={props.onRetry}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  return (
    <p className="p-3 text-center text-sm text-muted" role="status" data-cy="projects-select-empty">
      {t('empty')}
    </p>
  );
}
