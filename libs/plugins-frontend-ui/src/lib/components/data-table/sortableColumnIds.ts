// The ids of the columns a data table can sort by; the actions column never sorts
// FEATURE: one sortable and filterable table for core and plugins
import type { DataTableColumn } from './types';

export function sortableColumnIds<T>(columns: readonly DataTableColumn<T>[]): string[] {
  return columns.filter((column) => column.sortable && !column.isActions).map((column) => column.id);
}
