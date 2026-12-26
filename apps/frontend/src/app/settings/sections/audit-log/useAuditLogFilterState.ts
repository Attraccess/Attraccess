import { Dispatch, SetStateAction, useState } from 'react';
import type {
  DataTableSort,
  DataTableState,
  ServerDataTableColumn,
  ServerTableProps,
} from '@attraccess/plugins-frontend-ui';
import type { AuditControllerListResponse, AuditEntryDto, AuditSortField } from '@attraccess/react-query-client';
import type { UseQueryResult } from '@tanstack/react-query';
import { AuditFilters, AuditListQuery, emptyFilters } from './audit-log-model';
import { useAuditLogActivity } from './useAuditLogActivity';

export interface AuditLogFilterState {
  filters: AuditFilters;
  applied: AuditFilters;
  cursors: Array<number | undefined>;
  setCursors: Dispatch<SetStateAction<Array<number | undefined>>>;
  /** The table's sort (newest or oldest first), kept in the address; another sort starts on the first page. */
  table: DataTableState;
  /** The page of entries the applied filters, sort and cursor ask for. */
  activity: UseQueryResult<AuditControllerListResponse, unknown>;
  /** Loading and error of that page. The error stays while a retry runs, and also covers a failed refresh. */
  loadState: Pick<ServerTableProps<AuditEntryDto>, 'isLoading' | 'error'>;
  /** Why the applied filters cannot be listed, as a translation key; retrying does not help. */
  appliedFilterError: string | undefined;
  /**
   * The list's query parameters: the applied filters with the list's sort (and its current cursor, which an export
   * replaces); undefined while the filters are invalid.
   */
  filterQuery: AuditListQuery | undefined;
  dateFieldResetCount: number;
  filterError: string | undefined;
  setFilterError: (error: string | undefined) => void;
  activeFilterCount: number;
  updateFilter: (key: keyof AuditFilters, value: string) => void;
  applyFilters: () => void;
  clearFilters: () => void;
  filtersOpen: boolean;
  setFiltersOpen: (open: boolean) => void;
  advanced: boolean;
  setAdvanced: (advanced: boolean) => void;
  fromDateValid: boolean;
  setFromDateValid: (valid: boolean) => void;
  toDateValid: boolean;
  setToDateValid: (valid: boolean) => void;
}

const FIRST_PAGE: Array<number | undefined> = [undefined];

type Paging = { sortKey: string; cursors: Array<number | undefined> };

function sortKeyOf(sort: DataTableSort | undefined): string {
  return sort ? `${sort.column}:${sort.direction}` : '';
}

/** The cursors belong to one order: another sort, also one restored by Back or Forward, starts on its first page. */
function cursorsIn(paging: Paging, sortKey: string): Array<number | undefined> {
  return paging.sortKey === sortKey ? paging.cursors : FIRST_PAGE;
}

/**
 * Shared by the audit filter form (edits the draft), the activity list/pager (reads the applied filters) and the export
 * button. Owned by the section, above the tabs: the form's disclosure and date-validity state lives here too, because
 * the Activity panel unmounts on a tab switch and would otherwise collapse the filters after Settings -> Activity.
 * The sort lives here too, so the list and the export button ask for the same activity query.
 */
export function useAuditLogFilterState(
  /** The entry table's columns; the time column sorts. */
  columns: readonly ServerDataTableColumn<AuditEntryDto, `${AuditSortField}`>[],
): AuditLogFilterState {
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);
  const [applied, setApplied] = useState<AuditFilters>(emptyFilters);
  const [paging, setPaging] = useState<Paging>({
    sortKey: '',
    cursors: [undefined],
  });
  const [filterError, setFilterError] = useState<string>();
  const [dateFieldResetCount, setDateFieldResetCount] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [fromDateValid, setFromDateValid] = useState(true);
  const [toDateValid, setToDateValid] = useState(true);
  const { table, activity, loadState, appliedFilterError, filterQuery } = useAuditLogActivity({
    applied,
    columns,
    beforeId: (sort) => cursorsIn(paging, sortKeyOf(sort)).at(-1),
  });
  const sortKey = sortKeyOf(table.sort);
  const cursors = cursorsIn(paging, sortKey);
  const setCursors: Dispatch<SetStateAction<Array<number | undefined>>> = (next) =>
    setPaging((current) => {
      const currentCursors = cursorsIn(current, sortKey);
      return { sortKey, cursors: typeof next === 'function' ? next(currentCursors) : next };
    });
  const updateFilter = (key: keyof AuditFilters, value: string) =>
    setFilters((current) => ({ ...current, [key]: value }));
  const clearFilters = () => {
    setDateFieldResetCount((count) => count + 1);
    setFilters(emptyFilters);
    setApplied(emptyFilters);
    setCursors([undefined]);
    setFilterError(undefined);
  };
  const applyFilters = () => {
    setFilterError(undefined);
    setApplied({ ...filters });
    setCursors([undefined]);
    setFiltersOpen(false);
  };
  return {
    filters,
    applied,
    cursors,
    setCursors,
    table,
    activity,
    loadState,
    appliedFilterError,
    filterQuery,
    dateFieldResetCount,
    filterError,
    setFilterError,
    activeFilterCount: Object.values(applied).filter(Boolean).length,
    updateFilter,
    applyFilters,
    clearFilters,
    filtersOpen,
    setFiltersOpen,
    advanced,
    setAdvanced,
    fromDateValid,
    setFromDateValid,
    toDateValid,
    setToDateValid,
  };
}
