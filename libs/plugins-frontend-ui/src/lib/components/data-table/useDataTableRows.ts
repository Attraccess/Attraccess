// The rows a data table shows: in client mode filtered, searched, sorted and paged in memory; in server mode as given
// FEATURE: client tables sort, filter and page in memory
import { useMemo } from 'react';
import { useTranslationState } from '../../i18n';
import type { DataTableProps } from './DataTableProps';
import { filterRows, filterRowsByFilters } from './filterRows';
import { pageCount } from './pageCount';
import { sortRows } from './sortRows';
import type { DataTableSort, DataTableState } from './types';

export interface DataTableRows<T> {
  visible: T[];
  totalItems: number;
  /** The page shown: the requested one, at most the last. */
  page: number;
}

interface RowsInput<T extends object> {
  props: Pick<DataTableProps<T>, 'rows' | 'columns' | 'search' | 'mode' | 'totalItems' | 'pageSize' | 'filters'>;
  query: string;
  filterValues: Readonly<Record<string, string>>;
  sort: DataTableSort | undefined;
  page: number;
  language: string;
}

function selectRows<T extends object>({
  props,
  query,
  filterValues,
  sort,
  page,
  language,
}: RowsInput<T>): DataTableRows<T> {
  const rows = props.rows ?? [];
  if (props.mode === 'server') return { visible: [...rows], totalItems: props.totalItems ?? rows.length, page };
  const extraFields = typeof props.search === 'object' ? props.search.fields : undefined;
  const filtered = filterRows(
    filterRowsByFilters(rows, props.filters, filterValues),
    props.columns,
    query,
    extraFields,
  );
  const sorted = sortRows(filtered, props.columns, sort, language);
  if (!props.pageSize) return { visible: sorted, totalItems: sorted.length, page: 1 };
  const shown = Math.min(page, pageCount(sorted.length, props.pageSize));
  const start = (shown - 1) * props.pageSize;
  return { visible: sorted.slice(start, start + props.pageSize), totalItems: sorted.length, page: shown };
}

/**
 * Recomputed when the rows, columns, filters, search, sort, page, page size or language change. Callers that rebuild their
 * columns on every render re-sort on every render; memoise the columns to avoid that.
 */
export function useDataTableRows<T extends object>(props: DataTableProps<T>, state: DataTableState): DataTableRows<T> {
  const { language } = useTranslationState();
  const query = props.search ? state.query : '';
  const { sort, page, filters: filterValues } = state;
  const { rows, columns, search, mode, totalItems, pageSize, filters } = props;
  // The values object is rebuilt on every render; compare it by content.
  const filterKey = JSON.stringify(filterValues);
  return useMemo(
    () =>
      selectRows({
        props: { rows, columns, search, mode, totalItems, pageSize, filters },
        query,
        filterValues: JSON.parse(filterKey) as Record<string, string>,
        sort,
        page,
        language,
      }),
    [rows, columns, search, mode, totalItems, pageSize, filters, query, filterKey, sort, page, language],
  );
}
