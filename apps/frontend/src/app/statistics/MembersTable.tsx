import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MemberUsageStatisticsDto, UserSummaryDto } from '@attraccess/react-query-client';
import { useHours } from './useHours';
import de from './de.json';
import en from './en.json';

interface MembersTableProps {
  title: string;
  members: MemberUsageStatisticsDto[];
  nameOf: (user: UserSummaryDto) => string;
  /** Where a row leads; without it the rows are not clickable. */
  getRowHref?: (user: UserSummaryDto) => string | undefined;
}

export function MembersTable({ title, members, nameOf, getRowHref }: Readonly<MembersTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();

  const columns: DataTableColumn<MemberUsageStatisticsDto>[] = [
    {
      id: 'name',
      header: t('columns.member'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => nameOf(row.user),
      cell: (row) => nameOf(row.user),
    },
    {
      id: 'hours',
      header: t('columns.hours'),
      sortable: true,
      sortValue: (row) => row.minutes,
      cell: (row) => formatHours(row.minutes),
    },
    {
      id: 'sessions',
      header: t('columns.sessions'),
      sortable: true,
      sortValue: (row) => row.sessions,
      cell: (row) => formatNumber(row.sessions),
    },
    {
      id: 'activeDays',
      header: t('columns.activeDays'),
      sortable: true,
      sortValue: (row) => row.activeDays,
      cell: (row) => formatNumber(row.activeDays),
    },
    {
      id: 'resources',
      header: t('columns.resourcesUsed'),
      sortable: true,
      sortValue: (row) => row.resourcesUsed,
      cell: (row) => formatNumber(row.resourcesUsed),
    },
    {
      id: 'longest',
      header: t('columns.longestSession'),
      sortable: true,
      sortValue: (row) => row.longestSessionMinutes,
      cell: (row) => formatHours(row.longestSessionMinutes),
    },
  ];

  return (
    <DataTable<MemberUsageStatisticsDto>
      aria-label={title}
      columns={columns}
      rows={members}
      getRowId={(row) => row.user.id}
      search
      pageSize={10}
      urlPrefix="members"
      defaultSort={{ column: 'hours', direction: 'descending' }}
      emptyMessage={t('empty')}
      getRowHref={getRowHref && ((row) => getRowHref(row.user))}
      dependencies={[nameOf, getRowHref]}
      data-cy="statistics-members"
    />
  );
}
