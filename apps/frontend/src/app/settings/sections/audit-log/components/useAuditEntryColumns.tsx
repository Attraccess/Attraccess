// Columns of the audit log table; only the time sorts, as the log is paged by a cursor that follows time
// FEATURE: the audit log lists newest or oldest first
import {
  type ServerDataTableColumn,
  TableRowActions,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { EyeIcon } from 'lucide-react';
import { AuditEntryDto, AuditSortField } from '@attraccess/react-query-client';
import { useAuditDomainLabel } from '../useAuditDomainLabel';
import { actor } from './actor';
import { AuditEntrySigns } from './AuditEntrySigns';
import { auditLabel } from './auditLabel';
import { target } from './target';
import en from '../en.json';
import de from '../de.json';

/** The sortable column's id is the audit log API's sort field (`AuditSortField`). */
export function useAuditEntryColumns(
  onInspect: (entry: AuditEntryDto) => void,
): ServerDataTableColumn<AuditEntryDto, `${AuditSortField}`>[] {
  const { t } = useTranslations({ en, de });
  const domainLabel = useAuditDomainLabel();
  const formatDate = useDateTimeFormatter({ showTime: false });
  const formatTime = useDateTimeFormatter({ showDate: false, showSeconds: true });
  return [
    {
      id: 'activity',
      header: t('activity'),
      isRowHeader: true,
      cell: (entry) => (
        <div className="space-y-1">
          <p className="font-medium">{auditLabel('events', entry.action, t)}</p>
          <div className="flex flex-wrap gap-2 text-xs text-muted">
            <span>{domainLabel(entry.domain)}</span>
            <span>·</span>
            <span>{t(`outcomes.${entry.outcome}`)}</span>
          </div>
          <AuditEntrySigns entry={entry} />
        </div>
      ),
    },
    { id: 'actor', header: t('actor'), cell: (entry) => actor(entry, t) },
    {
      id: 'target',
      header: t('target'),
      cell: (entry) => <span className="break-words">{target(entry, t)}</span>,
    },
    {
      id: 'at',
      header: t('time'),
      sortable: true,
      cell: (entry) => (
        <time className="whitespace-nowrap text-xs text-muted" dateTime={entry.at}>
          {formatDate(entry.at)}
          <br />
          {formatTime(entry.at)}
        </time>
      ),
    },
    {
      id: 'actions',
      header: '',
      isActions: true,
      cell: (entry) => (
        <TableRowActions
          itemName={`${auditLabel('events', entry.action, t)} (#${entry.id})`}
          actions={[{ key: 'inspect', label: t('inspect'), icon: EyeIcon, onPress: () => onInspect(entry) }]}
        />
      ),
    },
  ];
}
