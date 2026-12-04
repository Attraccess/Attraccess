import { DataTable, type DataTableState, useTranslations } from '@attraccess/plugins-frontend-ui';
import { AuditEntryDto } from '@attraccess/react-query-client';
import { useAuditEntryColumns } from './useAuditEntryColumns';
import en from '../en.json';
import de from '../de.json';

/** One page of audit entries from md up; the time header sorts newest or oldest first on the server. */
export function AuditEntriesTable({
  items,
  state,
  onInspect,
}: {
  items: AuditEntryDto[];
  state: DataTableState;
  onInspect: (entry: AuditEntryDto) => void;
}) {
  const { t } = useTranslations({ en, de });
  const columns = useAuditEntryColumns(onInspect);
  return (
    <div className="hidden md:block">
      <DataTable<AuditEntryDto>
        aria-label={t('activity')}
        columns={columns}
        rows={items}
        mode="server"
        state={state}
        rowProps={(entry) => ({ textValue: entry.action })}
      />
    </div>
  );
}
