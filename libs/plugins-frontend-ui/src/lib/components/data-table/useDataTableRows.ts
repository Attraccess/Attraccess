// The rows a data table shows: in client mode filtered, sorted and paged in memory; in server mode as given
// FEATURE: client tables sort, filter and page in memory
import { useTranslationState } from '../../i18n';
import type { DataTableProps } from './DataTableProps';
import { filterRows } from './filterRows';
import { pageCount } from './DataTablePagination';
import { sortRows } from './sortRows';
import type { DataTableState } from './types';

export interface DataTableRows<T> {
  visible: T[];
  totalItems: number;
  /** The page shown: the requested one, at most the last. */
  page: number;
}

export function useDataTableRows<T extends object>(props: DataTableProps<T>, state: DataTableState): DataTableRows<T> {
  const { language } = useTranslationState();
  const rows = props.rows ?? [];
  if (props.mode === 'server') {
    return { visible: [...rows], totalItems: props.totalItems ?? rows.length, page: state.page };
  }
  const extraFields = typeof props.search === 'object' ? props.search.fields : undefined;
  const filtered = props.search ? filterRows(rows, props.columns, state.query, extraFields) : [...rows];
  const sorted = sortRows(filtered, props.columns, state.sort, language);
  if (!props.pageSize) return { visible: sorted, totalItems: sorted.length, page: 1 };
  const page = Math.min(state.page, pageCount(sorted.length, props.pageSize));
  const start = (page - 1) * props.pageSize;
  return { visible: sorted.slice(start, start + props.pageSize), totalItems: sorted.length, page };
}
