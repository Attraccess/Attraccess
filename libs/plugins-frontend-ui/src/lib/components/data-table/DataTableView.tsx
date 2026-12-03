// The shared data table: sortable headers, optional search and filters, paging and the empty, loading and error states
// FEATURE: one sortable and filterable table for core and plugins
import {
  cn,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
  TableSortableColumnHeader,
} from '@heroui/react';
import { TableActionsColumnHeader } from '../table-row-actions/TableActionsColumnHeader';
import { PINNED_ACTIONS_CELL_CLASS, PINNED_ACTIONS_COLUMN_CLASS } from '../table-row-actions/pinnedActionsColumn';
import { DataTableEmptyContent } from './DataTableEmptyContent';
import { DataTablePagination } from './DataTablePagination';
import type { DataTableProps } from './DataTableProps';
import { DataTableToolbar } from './DataTableToolbar';
import type { DataTableColumn, DataTableState } from './types';
import { useDataTableRows } from './useDataTableRows';
import { useServerPageClamp } from './useServerPageClamp';

function defaultRowId(row: unknown): string | number {
  return (row as { id: string | number }).id;
}

function ColumnHeader<T extends object>({ column }: Readonly<{ column: DataTableColumn<T> }>) {
  if (column.isActions) return <TableActionsColumnHeader />;
  if (column.isHeaderHidden) return <span className="sr-only">{column.header}</span>;
  return column.header;
}

function headerColumn<T extends object>(column: DataTableColumn<T>) {
  const sortable = !!column.sortable && !column.isActions;
  return (
    <TableColumn
      key={column.id}
      id={column.id}
      isRowHeader={column.isRowHeader}
      allowsSorting={sortable}
      width={column.width}
      minWidth={column.minWidth}
      className={cn(column.className, column.headerClassName, column.isActions && PINNED_ACTIONS_COLUMN_CLASS)}
    >
      {sortable ? (
        ({ sortDirection }) => (
          <TableSortableColumnHeader sortDirection={sortDirection}>{column.header}</TableSortableColumnHeader>
        )
      ) : (
        <ColumnHeader column={column} />
      )}
    </TableColumn>
  );
}

export function DataTableView<T extends object>(props: Readonly<DataTableProps<T> & { state: DataTableState }>) {
  const { columns, state, rowProps, renderRow, pageSize } = props;
  const getRowId = props.getRowId ?? defaultRowId;
  const rows = useDataTableRows(props, state);
  useServerPageClamp(props, state);
  const search = typeof props.search === 'object' ? props.search : {};
  const isFiltered = (!!props.search && state.query.trim() !== '') || !!props.isFiltered;

  const renderDefaultRow = (row: T) => {
    const id = getRowId(row);
    return (
      <TableRow key={id} id={id} {...rowProps?.(row)}>
        {columns.map((column) => (
          <TableCell
            key={column.id}
            className={cn(column.className, column.cellClassName, column.isActions && PINNED_ACTIONS_CELL_CLASS)}
          >
            {column.cell?.(row)}
          </TableCell>
        ))}
      </TableRow>
    );
  };

  return (
    <div className={cn('flex flex-col gap-3 min-w-0', props.className)}>
      <DataTableToolbar
        hasSearch={!!props.search}
        query={state.query}
        onQueryChange={state.setQuery}
        placeholder={search.placeholder}
        data-cy={props['data-cy']}
      >
        {props.toolbar}
      </DataTableToolbar>
      <Table data-cy={props['data-cy']}>
        <TableScrollContainer>
          <TableContent
            {...props.contentProps}
            aria-label={props['aria-label']}
            sortDescriptor={state.sort}
            onSortChange={(descriptor) =>
              state.setSort({ column: String(descriptor.column), direction: descriptor.direction })
            }
          >
            <TableHeader>{columns.map(headerColumn)}</TableHeader>
            <TableBody
              items={rows.visible}
              dependencies={[columns, ...(props.dependencies ?? [])]}
              renderEmptyState={() => (
                <DataTableEmptyContent
                  isLoading={props.isLoading}
                  loadingLabel={props.loadingLabel}
                  error={props.error}
                  isFiltered={isFiltered}
                  onClearFilter={() => {
                    state.setQuery('');
                    props.onClearFilters?.();
                  }}
                  emptyContent={props.emptyContent}
                  emptyMessage={props.emptyMessage}
                  data-cy={props['data-cy']}
                />
              )}
            >
              {(row) => (renderRow ?? renderDefaultRow)(row)}
            </TableBody>
          </TableContent>
        </TableScrollContainer>
      </Table>
      {pageSize !== undefined && (
        <DataTablePagination
          page={rows.page}
          pageSize={pageSize}
          totalItems={rows.totalItems}
          onPageChange={state.setPage}
          data-cy={props['data-cy'] && `${props['data-cy']}-pagination`}
        />
      )}
    </div>
  );
}
