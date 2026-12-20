import {
  DataTable,
  type DataTableErrorState,
  type DataTableState,
  type ServerDataTableColumn,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { AuditEntryDto, AuditSortField } from '@attraccess/react-query-client';
import type { ReactNode } from 'react';
import { MobileEntries } from './MobileEntries';
import en from '../en.json';
import de from '../de.json';

interface AuditEntriesTableProps {
  items: AuditEntryDto[];
  /** From `useAuditEntryColumns`; the time column sorts. */
  columns: readonly ServerDataTableColumn<AuditEntryDto, `${AuditSortField}`>[];
  state: DataTableState;
  onInspect: (entry: AuditEntryDto) => void;
  /** The filter form, on its own row above the entries. */
  filterForm: ReactNode;
  /** A filter is applied; an empty page then offers to clear the filters. */
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  isLoading: boolean;
  error: DataTableErrorState | null;
}

/**
 * One page of audit entries: a table from md up and cards below; the time header sorts newest or oldest first on the
 * server. The filter form sits in the table's filter row; paging by cursor stays with the caller.
 */
export function AuditEntriesTable(props: Readonly<AuditEntriesTableProps>) {
  const { items, state, onInspect } = props;
  const { t } = useTranslations({ en, de });
  return (
    <DataTable<AuditEntryDto>
      aria-label={t('activity')}
      data-cy="audit-log-table"
      columns={props.columns}
      rows={items}
      mode="server"
      state={state}
      filters={[
        {
          kind: 'custom',
          id: 'audit',
          content: props.filterForm,
          isActive: props.hasActiveFilters,
          onClear: props.onClearFilters,
        },
      ]}
      smallScreenContent={<MobileEntries items={items} onInspect={onInspect} />}
      rowProps={(entry) => ({ textValue: entry.action, onAction: () => onInspect(entry) })}
      isLoading={props.isLoading}
      loadingLabel={t('loading')}
      error={props.error}
      emptyMessage={t('emptyMessage')}
    />
  );
}
