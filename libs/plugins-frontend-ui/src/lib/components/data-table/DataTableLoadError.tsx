// What a data table, or a card outside one, shows when its data failed to load: the error and, if possible, a retry
// FEATURE: every table explains why it shows no rows
import { Button } from '@heroui/react';
import { CircleAlertIcon, RotateCwIcon } from 'lucide-react';
import { useTranslations } from '../../i18n';
import type { DataTableErrorState } from './types';
import en from './en.json';
import de from './de.json';

export interface DataTableLoadErrorProps {
  error: DataTableErrorState;
  /** Prefix of the `-load-error` and `-retry-button` test ids. */
  'data-cy'?: string;
}

/** The load error of a `DataTable`, also for content outside a table that loads from a query, such as a chart card. */
export function DataTableLoadError({ error, 'data-cy': dataCy }: Readonly<DataTableLoadErrorProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-6 text-center" data-cy={dataCy && `${dataCy}-load-error`}>
      <div role="alert" className="flex flex-col items-center gap-2">
        <CircleAlertIcon size={36} className="text-danger" />
        <div>
          <p className="text-sm font-medium text-balance text-foreground">{error.title ?? t('loadError.title')}</p>
          {error.description && <p className="text-sm text-default-500">{error.description}</p>}
        </div>
      </div>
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
