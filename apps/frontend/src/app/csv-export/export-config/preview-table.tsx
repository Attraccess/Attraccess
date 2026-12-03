// Preview table for the CSV export page — first N rows with selected columns
// FEATURE: CSV export — data sample shown before download
import { DataTable, DataTableColumn, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Button, Spinner } from '@heroui/react';
import { QueryStatus } from '@tanstack/react-query';
import { RotateCwIcon } from 'lucide-react';
import { memo } from 'react';

interface PreviewColumn {
  key: string;
  label: string;
}

interface PreviewRow {
  key: string;
  columns: Array<{ key: string; value: string }>;
}

interface Props {
  columns: PreviewColumn[];
  rows: PreviewRow[];
  totalCount: number;
  previewLimit: number;
  ariaLabel: string;
  titleLabel: (vars: { count: number }) => string;
  rowCountLabel: (vars: { count: number }) => string;
  errorLabel: string;
  refreshLabel: string;
  refetch?: () => unknown;
  queryStatus: QueryStatus;
}

// Memoised: the parent re-renders on every keystroke in the column editor, the preview only when its deferred data changes.
export const PreviewTable = memo(function PreviewTable(props: Props) {
  const {
    columns,
    rows,
    totalCount,
    previewLimit,
    ariaLabel,
    titleLabel,
    rowCountLabel,
    errorLabel,
    refreshLabel,
    refetch,
    queryStatus,
  } = props;

  const limited = rows.slice(0, previewLimit);
  const tableColumns: DataTableColumn<PreviewRow>[] = columns.map((column, index) => ({
    id: column.key,
    header: column.label,
    isRowHeader: index === 0,
    cellClassName: 'whitespace-nowrap',
    cell: (row) => row.columns.find((cell) => cell.key === column.key)?.value,
  }));

  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{titleLabel({ count: previewLimit })}</span>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">{rowCountLabel({ count: totalCount })}</span>
          {refetch && (
            <Button
              size="sm"
              variant="outline"
              isIconOnly
              onPress={() => refetch()}
              data-cy="resource-usage-export-refresh-button"
              aria-label={refreshLabel}
            >
              <RotateCwIcon className={'size-4 ' + (queryStatus === 'pending' ? 'animate-spin' : '')} />
            </Button>
          )}
        </div>
      </div>

      {queryStatus === 'error' ? (
        <StatusAlert status="danger" data-cy="resource-usage-export-error">
          {errorLabel}
        </StatusAlert>
      ) : (
        <div className="border border-border rounded-md">
          {queryStatus === 'pending' ? (
            <div className="flex items-center justify-center py-12">
              <Spinner />
            </div>
          ) : (
            // Rows keep the export's order: the preview shows exactly what the file will start with.
            <DataTable<PreviewRow>
              aria-label={ariaLabel}
              data-cy="resource-usage-export-table"
              columns={tableColumns}
              rows={limited}
              getRowId={(row) => row.key}
            />
          )}
        </div>
      )}
    </div>
  );
});
