// What a data table shows when its rows failed to load: the error and, when possible, a retry button
// FEATURE: every table explains why it shows no rows
import { Button } from '@heroui/react';
import { RotateCwIcon } from 'lucide-react';
import { useTranslations } from '../../i18n';
import { StatusAlert } from '../StatusAlert';
import type { DataTableErrorState } from './types';
import en from './en.json';
import de from './de.json';

export interface DataTableLoadErrorProps {
  error: DataTableErrorState;
  /** Prefix of the `-load-error` and `-retry-button` test ids. */
  'data-cy'?: string;
}

export function DataTableLoadError({ error, 'data-cy': dataCy }: Readonly<DataTableLoadErrorProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-center gap-3 py-4" data-cy={dataCy && `${dataCy}-load-error`}>
      <StatusAlert status="danger" role="alert" title={error.title ?? t('loadError.title')}>
        {error.description}
      </StatusAlert>
      {error.onRetry && (
        <Button
          size="sm"
          variant="secondary"
          isPending={error.isRetrying}
          onPress={error.onRetry}
          data-cy={dataCy && `${dataCy}-retry-button`}
        >
          <RotateCwIcon className="size-4" />
          {t('loadError.retry')}
        </Button>
      )}
    </div>
  );
}
