// The filters of the file list and the page of it that is shown. Sorted, filtered and paged here rather than by the
// table, because the cards of a phone show the same page. Used by LibraryList.
import {
  filterRows,
  sortRows,
  type DataTableColumn,
  type DataTableSelectFilter,
  type DataTableState,
} from '@attraccess/plugins-frontend-ui';
import type { LibraryEntry, SlicerPrinter } from '../../../shared/slicer/types';

const ALL = 'all';
const MINE = 'mine';

export function libraryFilters({
  t,
  printers,
  entries,
  manager,
  userId,
}: {
  t: (key: string) => string;
  printers: Pick<SlicerPrinter, 'id' | 'name'>[];
  entries: LibraryEntry[];
  manager: boolean;
  userId: number | undefined;
}): DataTableSelectFilter<LibraryEntry>[] {
  const printer: DataTableSelectFilter<LibraryEntry> = {
    id: 'printer',
    // It leaves only what has something for the printer: a model never sliced for it is not shown.
    label: t('slicer.files.slicedFor'),
    defaultValue: ALL,
    options: [
      { value: ALL, label: t('prints.all') },
      ...printers.map((item) => ({ value: String(item.id), label: item.name })),
    ],
    matches: (entry, value) => value === ALL || entry.printers.some((item) => String(item.printerId) === value),
  };
  if (!manager) return [printer];
  // Who manages the printers can look at everybody's files, starting with their own.
  const owners = [...new Map(entries.map((entry) => [entry.userId, entry.owner])).entries()].filter(
    ([id, name]) => id !== userId && name,
  );
  return [
    printer,
    {
      id: 'owner',
      label: t('slicer.files.owner'),
      defaultValue: MINE,
      options: [
        { value: MINE, label: t('slicer.files.mine') },
        { value: ALL, label: t('slicer.files.everybody') },
        ...owners.map(([id, name]) => ({ value: String(id), label: name as string })),
      ],
      expandingValues: [ALL, ...owners.map(([id]) => String(id))],
      matches: (entry, value) => value === ALL || entry.userId === (value === MINE ? userId : Number(value)),
    },
  ];
}

export function libraryPage(
  entries: LibraryEntry[],
  {
    columns,
    filters,
    state,
    language,
    size,
  }: {
    columns: DataTableColumn<LibraryEntry>[];
    filters: DataTableSelectFilter<LibraryEntry>[];
    state: Pick<DataTableState, 'debouncedQuery' | 'filters' | 'sort' | 'page'>;
    language: string;
    size: number;
  },
): { total: number; shown: LibraryEntry[] } {
  const found = filterRows(entries, columns, state.debouncedQuery).filter((entry) =>
    filters.every((filter) => filter.matches?.(entry, state.filters[filter.id] ?? filter.defaultValue) ?? true),
  );
  const sorted = sortRows(found, columns, state.sort, language);
  return { total: found.length, shown: sorted.slice((state.page - 1) * size, state.page * size) };
}
