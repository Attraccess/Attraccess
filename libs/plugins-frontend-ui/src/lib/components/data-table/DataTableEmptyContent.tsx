// What a data table shows instead of rows: loading, a load error with retry, no match for the search, or empty
// FEATURE: every table explains why it shows no rows
import type { ReactNode } from 'react';
import { EmptyState } from '../EmptyState';
import { TableDataLoadingIndicator } from '../loading-indicator';
import { DataTableLoadError } from './DataTableLoadError';
import { DataTableNoMatch } from './DataTableNoMatch';
import { DataTableVisibleArea } from './DataTableVisibleArea';
import type { DataTableErrorState } from './types';

interface DataTableEmptyContentProps {
  isLoading?: boolean;
  loadingLabel?: string;
  error?: DataTableErrorState | null;
  /** A search or filter is active, so "no rows" means nothing matched. */
  isFiltered: boolean;
  /** A search is active, so "no match" names it. */
  hasSearch?: boolean;
  /** A filter narrows the rows, so "no match" names the filters. */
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
  if (error)
    return (
      // A table can be wider than a phone screen; centred on the whole table, the message would be cut off.
      <DataTableVisibleArea>
        <DataTableLoadError error={error} data-cy={props['data-cy']} />
      </DataTableVisibleArea>
    );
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
