import {
  Button,
  DataTableErrorState,
  DataTableLoadError,
  StatusAlert,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Skeleton } from '@heroui/react';
import de from './de.json';
import en from './en.json';

interface StatisticsStatusProps {
  /** The URL has a filter that cannot be read. */
  isInvalid: boolean;
  onRemoveInvalid: () => void;
  error: DataTableErrorState | undefined;
  hasData: boolean;
}

/** What stands above or instead of the figures: the unreadable filter, the load error or the placeholder. */
export function StatisticsStatus({ isInvalid, onRemoveInvalid, error, hasData }: Readonly<StatisticsStatusProps>) {
  const { t } = useTranslations({ de, en });

  if (isInvalid) {
    return (
      <div className="flex flex-col items-start gap-2">
        <StatusAlert status="warning" title={t('invalidFilter.title')}>
          {t('invalidFilter.description')}
        </StatusAlert>
        <Button variant="secondary" onPress={onRemoveInvalid} data-cy="statistics-remove-invalid">
          {t('invalidFilter.remove')}
        </Button>
      </div>
    );
  }
  if (error) return <DataTableLoadError error={error} data-cy="statistics" />;
  return hasData ? null : <Skeleton className="h-64 w-full" />;
}
