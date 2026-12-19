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
import { PINNED_ACTIONS_CELL_CLASS, PINNED_ACTIONS_COLUMN_CLASS } from '../table-row-actions/pinnedActionsColumn';
import { DataTableColumnHeader } from './DataTableColumnHeader';
import { dataTableCellProps } from './dataTableCellProps';
import { dataTableRowProps } from './dataTableRowProps';
import { DataTableEmptyContent } from './DataTableEmptyContent';
import { DataTablePagination } from './DataTablePagination';
import type { DataTableProps } from './DataTableProps';
import { DataTableToolbar } from './DataTableToolbar';
import { rowLinkMiddleClickProps } from './rowLinkMiddleClickProps';
import type { DataTableColumn, DataTableCustomFilter, DataTableSelectFilter, DataTableState } from './types';
import { useDataTableRows } from './useDataTableRows';
import { useServerPageClamp } from './useServerPageClamp';

function defaultRowId(row: unknown): string | number {
  return (row as { id: string | number }).id;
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
        <DataTableColumnHeader column={column} />
      )}
    </TableColumn>
  );
}

export function DataTableView<T extends object>(props: Readonly<DataTableProps<T> & { state: DataTableState }>) {
  const { columns, state, rowProps, getRowHref, renderRow, pageSize } = props;
  const getRowId = props.getRowId ?? defaultRowId;
  const rows = useDataTableRows(props, state);
  useServerPageClamp(props, state);
  const search = typeof props.search === 'object' ? props.search : {};
  const filters = props.filters ?? [];
  const selectFilters = filters.filter((filter): filter is DataTableSelectFilter<T> => filter.kind !== 'custom');
  const customFilters = filters.filter((filter): filter is DataTableCustomFilter => filter.kind === 'custom');
  const hasActiveFilter =
    selectFilters.some((filter) => {
      const value = state.filters[filter.id] ?? filter.defaultValue;
      return value !== filter.defaultValue && !filter.expandingValues?.includes(value);
    }) || customFilters.some((filter) => filter.isActive);
  const isSearching = !!props.search && state.query.trim() !== '';
  const isFiltered = isSearching || hasActiveFilter;
  const clearSearchAndFilters = () => {
    state.clearSearchAndFilters((params) => customFilters.forEach((filter) => filter.clearUrlParams?.(params)));
    customFilters.forEach((filter) => filter.onClear?.());
  };
  const hasRows = rows.visible.length > 0;

  const renderDefaultRow = (row: T) => {
    const id = getRowId(row);
    return (
      <TableRow key={id} id={id} {...dataTableRowProps(rowProps?.(row), getRowHref?.(row))}>
        {columns.map((column) => (
          <TableCell
            key={column.id}
            {...dataTableCellProps}
            className={cn(column.className, column.cellClassName, column.isActions && PINNED_ACTIONS_CELL_CLASS)}
          >
            {column.cell?.(row)}
          </TableCell>
        ))}
      </TableRow>
    );
  };

  return (
    <div className={cn('flex flex-col gap-3 min-w-0', props.className)} {...rowLinkMiddleClickProps}>
      <DataTableToolbar
        hasSearch={!!props.search}
        state={state}
        placeholder={search.placeholder}
        selectFilters={selectFilters as DataTableSelectFilter<never>[]}
        customFilters={customFilters}
        data-cy={props['data-cy']}
      >
        {props.toolbar}
      </DataTableToolbar>
      {props.smallScreenContent && hasRows && <div className="md:hidden">{props.smallScreenContent}</div>}
      <Table data-cy={props['data-cy']} className={cn(props.smallScreenContent && hasRows && 'hidden md:block')}>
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
                  hasSearch={isSearching}
                  hasFilters={hasActiveFilter}
                  onClearFilter={clearSearchAndFilters}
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
