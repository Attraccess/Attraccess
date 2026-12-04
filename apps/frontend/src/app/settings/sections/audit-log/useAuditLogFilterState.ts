import { Dispatch, SetStateAction, useState } from 'react';
import { type DataTableState, useTableUrlState } from '@attraccess/plugins-frontend-ui';
import { AuditFilters, emptyFilters } from './audit-log-model';
import { AUDIT_TABLE_SORT_COLUMNS } from './components/useAuditEntryColumns';

export interface AuditLogFilterState {
  filters: AuditFilters;
  applied: AuditFilters;
  cursors: Array<number | undefined>;
  setCursors: Dispatch<SetStateAction<Array<number | undefined>>>;
  /** The table's sort (newest or oldest first), kept in the address; another sort starts on the first page. */
  table: DataTableState;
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

/**
 * Shared by the audit filter form (edits the draft), the activity list/pager (reads the applied filters) and the export
 * button. Owned by the section, above the tabs: the form's disclosure and date-validity state lives here too, because
 * the Activity panel unmounts on a tab switch and would otherwise collapse the filters after Settings -> Activity.
 * The sort lives here too, so the list and the export button ask for the same activity query.
 */
export function useAuditLogFilterState(): AuditLogFilterState {
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);
  const [applied, setApplied] = useState<AuditFilters>(emptyFilters);
  const [paging, setPaging] = useState<{ sortKey: string; cursors: Array<number | undefined> }>({
    sortKey: '',
    cursors: [undefined],
  });
  const [filterError, setFilterError] = useState<string>();
  const [dateFieldResetCount, setDateFieldResetCount] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [fromDateValid, setFromDateValid] = useState(true);
  const [toDateValid, setToDateValid] = useState(true);
  const table = useTableUrlState({
    defaultSort: { column: 'at', direction: 'descending' },
    sortableColumns: AUDIT_TABLE_SORT_COLUMNS,
  });
  // The cursors belong to one order: another sort, also one restored by Back or Forward, starts on its first page.
  const sortKey = table.sort ? `${table.sort.column}:${table.sort.direction}` : '';
  const cursors = paging.sortKey === sortKey ? paging.cursors : FIRST_PAGE;
  const setCursors: Dispatch<SetStateAction<Array<number | undefined>>> = (next) =>
    setPaging((current) => {
      const currentCursors = current.sortKey === sortKey ? current.cursors : FIRST_PAGE;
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
