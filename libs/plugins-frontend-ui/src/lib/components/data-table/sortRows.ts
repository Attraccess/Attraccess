// Stable client-side sort of a table's rows by one column, with empty values last in both directions
// FEATURE: client tables sort by column header
import { compareNonEmpty, isEmptySortValue } from './compareSortValues';
import type { DataTableColumn, DataTableSort } from './types';

/** Returns a new array; rows that compare equal keep their order. Unsortable or unknown columns leave it as is. */
export function sortRows<T>(
  rows: readonly T[],
  columns: readonly DataTableColumn<T>[],
  sort: DataTableSort | undefined,
  locale?: string,
): T[] {
  const column = sort && columns.find((candidate) => candidate.id === sort.column);
  if (!sort || !column?.sortable || (!column.compare && !column.sortValue)) return [...rows];
  const sign = sort.direction === 'descending' ? -1 : 1;
  const { compare, sortValue } = column;

  const indexed = rows.map((row, index) => ({ row, index, value: sortValue?.(row) }));
  indexed.sort((a, b) => {
    if (compare) return sign * compare(a.row, b.row) || a.index - b.index;
    const aEmpty = isEmptySortValue(a.value);
    const bEmpty = isEmptySortValue(b.value);
    if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
    return sign * compareNonEmpty(a.value as never, b.value as never, locale) || a.index - b.index;
  });
  return indexed.map((entry) => entry.row);
}
