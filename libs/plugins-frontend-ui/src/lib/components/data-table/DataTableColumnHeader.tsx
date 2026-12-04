// The header of a data table column that does not sort: the actions header, a screen-reader-only header, or the text
// FEATURE: one sortable and filterable table for core and plugins
import { TableActionsColumnHeader } from '../table-row-actions/TableActionsColumnHeader';
import type { DataTableColumn } from './types';

export function DataTableColumnHeader<T extends object>({ column }: Readonly<{ column: DataTableColumn<T> }>) {
  if (column.isActions) return <TableActionsColumnHeader />;
  if (column.isHeaderHidden) return <span className="sr-only">{column.header}</span>;
  return column.header;
}
