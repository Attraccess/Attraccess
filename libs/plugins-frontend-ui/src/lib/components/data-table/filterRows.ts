// Client-side text search over a table's searchable columns and extra search fields
// FEATURE: client tables filter as you type
import { isEmptySortValue } from './compareSortValues';
import type { DataTableColumn, DataTableSortValue } from './types';

function texts(value: DataTableSortValue | DataTableSortValue[]): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values
    .filter((entry) => !isEmptySortValue(entry))
    .map((entry) => (entry instanceof Date ? entry.toISOString() : String(entry)).toLocaleLowerCase());
}

/** Rows where any searchable value contains every word of the query, case-insensitively. */
export function filterRows<T>(
  rows: readonly T[],
  columns: readonly DataTableColumn<T>[],
  query: string,
  extraFields?: (row: T) => DataTableSortValue[],
): T[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  const searchable = columns.filter((column) => column.searchable && (column.searchValue ?? column.sortValue));

  return rows.filter((row) => {
    const haystack = [
      ...searchable.flatMap((column) => texts((column.searchValue ?? column.sortValue)?.(row))),
      ...(extraFields ? texts(extraFields(row)) : []),
    ];
    return words.every((word) => haystack.some((text) => text.includes(word)));
  });
}
