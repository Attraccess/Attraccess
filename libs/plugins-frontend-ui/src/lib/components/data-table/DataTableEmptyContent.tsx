// What a data table shows instead of rows: loading, a load error with retry, no match for the search, or empty
// FEATURE: every table explains why it shows no rows
import type { ReactNode } from 'react';
import { Button } from '@heroui/react';
import { RotateCwIcon, SearchXIcon } from 'lucide-react';
import { useTranslations } from '../../i18n';
import { EmptyState } from '../EmptyState';
import { TableDataLoadingIndicator } from '../loading-indicator';
import { StatusAlert } from '../StatusAlert';
import type { DataTableErrorState } from './types';
import en from './en.json';
import de from './de.json';

interface DataTableEmptyContentProps {
  isLoading?: boolean;
  loadingLabel?: string;
  error?: DataTableErrorState | null;
  /** A search or filter is active, so "no rows" means nothing matched. */
  isFiltered: boolean;
  onClearFilter: () => void;
  emptyContent?: ReactNode;
  emptyMessage?: string;
  'data-cy'?: string;
}

function LoadError({ error, dataCy }: Readonly<{ error: DataTableErrorState; dataCy?: string }>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-center gap-3 py-4" data-cy={dataCy && `${dataCy}-load-error`}>
      <StatusAlert status="danger" title={error.title ?? t('loadError.title')}>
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

function NoMatch({ onClear, dataCy }: Readonly<{ onClear: () => void; dataCy?: string }>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-6" data-cy={dataCy && `${dataCy}-no-match`}>
      <SearchXIcon size={36} className="text-default-300" />
      <p className="text-sm text-default-500">{t('noMatch.message')}</p>
      <Button size="sm" variant="secondary" onPress={onClear} data-cy={dataCy && `${dataCy}-clear-search`}>
        {t('noMatch.clear')}
      </Button>
    </div>
  );
}

export function DataTableEmptyContent(props: Readonly<DataTableEmptyContentProps>) {
  const { isLoading, loadingLabel, error, isFiltered, onClearFilter, emptyContent, emptyMessage } = props;
  if (isLoading) return <TableDataLoadingIndicator label={loadingLabel} />;
  if (error) return <LoadError error={error} dataCy={props['data-cy']} />;
  if (isFiltered) return <NoMatch onClear={onClearFilter} dataCy={props['data-cy']} />;
  return emptyContent ?? <EmptyState message={emptyMessage} />;
}
