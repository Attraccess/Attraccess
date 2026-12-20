import {
  DataTable,
  TableRowActions,
  type DataTableColumn,
  type DataTableFilter,
} from '@attraccess/plugins-frontend-ui';
import { CheckIcon, XIcon } from 'lucide-react';
import type { AskedAction } from '../api';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  rows: Reservation[] | undefined;
  timezone: string | null;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onAction: (action: AskedAction, reservation: Reservation) => void;
}

const isChange = (row: Reservation) => row.status === 'confirmed' && row.change !== null;
const requestedAt = (row: Reservation) => row.change?.requestedAt ?? row.createdAt;

/** What waits for a manager: new bookings and requested new times, each with its decision in the ⋮ menu. */
export function ApprovalsTable({ rows, timezone, isLoading, error, onRetry, onAction }: Readonly<Props>) {
  const { t, language } = useReservationsTranslations();
  const typeOf = (row: Reservation) => (isChange(row) ? t('approvals.type.change') : t('approvals.type.new'));
  const format = useFormatters(timezone);

  const resources = [...new Map((rows ?? []).map((row) => [row.resourceId, row.resourceName ?? `#${row.resourceId}`]))]
    .map(([id, name]) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const filters: DataTableFilter<Reservation>[] = [
    {
      id: 'resource',
      label: t('approvals.filters.resource'),
      defaultValue: 'all',
      options: [{ value: 'all', label: t('calendar.filters.allResources') }, ...resources],
      matches: (row, value) => String(row.resourceId) === value,
      'data-cy': 'reservations-approvals-resource',
    },
    {
      id: 'type',
      label: t('approvals.filters.type'),
      defaultValue: 'all',
      options: [
        { value: 'all', label: t('approvals.filters.allTypes') },
        { value: 'new', label: t('approvals.type.new') },
        { value: 'change', label: t('approvals.type.change') },
      ],
      matches: (row, value) => (value === 'change') === isChange(row),
      'data-cy': 'reservations-approvals-type',
    },
  ];

  const columns: DataTableColumn<Reservation>[] = [
    {
      id: 'resource',
      header: t('approvals.columns.resource'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => row.resourceName,
      cellClassName: 'rv:font-medium',
      cell: (row) => row.resourceName ?? `#${row.resourceId}`,
    },
    {
      id: 'person',
      header: t('approvals.columns.person'),
      sortable: true,
      searchable: true,
      sortValue: (row) => row.userName,
      cell: (row) => row.userName ?? '–',
    },
    {
      id: 'time',
      header: t('approvals.columns.time'),
      sortable: true,
      sortValue: (row) => new Date((isChange(row) && row.change ? row.change : row).startTime),
      cell: (row) =>
        isChange(row) && row.change ? (
          <span className="rv:flex rv:flex-col">
            <span>{format.range(row.change.startTime, row.change.endTime)}</span>
            <span className="rv:text-xs rv:text-muted">
              {t('approvals.previously', { range: format.range(row.startTime, row.endTime) })}
            </span>
          </span>
        ) : (
          format.range(row.startTime, row.endTime)
        ),
    },
    {
      id: 'type',
      header: t('approvals.columns.type'),
      sortable: true,
      sortValue: typeOf,
      // Every row waits for a decision, so the cell names the request, in the words of its filter and sort.
      cell: typeOf,
    },
    {
      id: 'requested',
      header: t('approvals.columns.requested'),
      sortable: true,
      className: 'rv:hidden rv:lg:table-cell',
      sortValue: (row) => {
        const value = requestedAt(row);
        return value ? new Date(value) : null;
      },
      cell: (row) => {
        const value = requestedAt(row);
        return value ? format.dayTime(value) : '–';
      },
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (row) => {
        const change = isChange(row);
        return (
          <TableRowActions
            itemName={`${row.resourceName ?? ''} ${format.range(row.startTime, row.endTime)}`}
            actions={[
              {
                key: 'approve',
                label: t(change ? 'actions.approve-change.label' : 'actions.approve.label'),
                icon: CheckIcon,
                isHidden: change ? !row.canDecideChange : !row.canDecide,
                onPress: () => onAction(change ? 'approve-change' : 'approve', row),
                'data-cy': `reservations-approvals-approve-${row.id}`,
              },
              {
                key: 'reject',
                label: t(change ? 'actions.reject-change.label' : 'actions.reject.label'),
                icon: XIcon,
                tone: 'danger',
                isHidden: change ? !row.canDecideChange : !row.canDecide,
                onPress: () => onAction(change ? 'reject-change' : 'reject', row),
                'data-cy': `reservations-approvals-reject-${row.id}`,
              },
            ]}
            data-cy={`reservations-approvals-actions-${row.id}`}
          />
        );
      },
    },
  ];

  return (
    <DataTable<Reservation>
      aria-label={t('approvals.title')}
      data-cy="reservations-approvals-table"
      columns={columns}
      rows={rows}
      getRowHref={(row) => `/reservations/${row.id}`}
      rowProps={(row) => ({ 'data-cy': `reservations-approvals-row-${row.id}` })}
      urlPrefix="approvals"
      defaultSort={{ column: 'time', direction: 'ascending' }}
      search={{ placeholder: t('approvals.search') }}
      filters={filters}
      pageSize={25}
      isLoading={isLoading}
      loadingLabel={t('common.loading')}
      error={error ? { title: t('approvals.loadFailed'), onRetry } : null}
      emptyMessage={t('approvals.empty')}
      dependencies={[language, timezone]}
    />
  );
}
