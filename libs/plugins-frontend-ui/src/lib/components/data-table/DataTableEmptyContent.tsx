// What a data table shows instead of rows: loading, a load error with retry, no match for the search, or empty
// FEATURE: every table explains why it shows no rows
import type { ReactNode } from 'react';
import { EmptyState } from '../EmptyState';
import { TableDataLoadingIndicator } from '../loading-indicator';
import { DataTableLoadError } from './DataTableLoadError';
import { DataTableNoMatch } from './DataTableNoMatch';
import type { DataTableErrorState } from './types';

interface DataTableEmptyContentProps {
  isLoading?: boolean;
  loadingLabel?: string;
  error?: DataTableErrorState | null;
  /** A search or filter is active, so "no rows" means nothing matched. */
  isFiltered: boolean;
  /** The table has a search field, so "no match" names it. */
  hasSearch?: boolean;
  /** The table has filters besides the search, so "no match" names them too. */
  hasFilters?: boolean;
  onClearFilter: () => void;
  emptyContent?: ReactNode;
  emptyMessage?: string;
  'data-cy'?: string;
}

/** Loading wins over an error, an error over "no match", and "no match" over the plain empty state. */
export function DataTableEmptyContent(props: Readonly<DataTableEmptyContentProps>) {
  const { isLoading, loadingLabel, error, isFiltered, onClearFilter, emptyContent, emptyMessage } = props;
  if (isLoading) return <TableDataLoadingIndicator label={loadingLabel} />;
  if (error) return <DataTableLoadError error={error} dataCy={props['data-cy']} />;
  if (isFiltered)
    return (
      <DataTableNoMatch
        onClear={onClearFilter}
        hasSearch={props.hasSearch}
        hasFilters={props.hasFilters}
        dataCy={props['data-cy']}
      />
    );
  return emptyContent ?? <EmptyState message={emptyMessage} />;
}
