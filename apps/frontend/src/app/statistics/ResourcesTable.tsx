import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useHours } from './useHours';
import de from './de.json';
import en from './en.json';

/** One machine; the last two values exist only in the figures of all members. */
export interface ResourceStatisticsRow {
  resourceId: number;
  resourceName: string;
  sessions: number;
  minutes: number;
  members?: number;
  longestSessionMinutes?: number;
}

interface ResourcesTableProps {
  title: string;
  resources: ResourceStatisticsRow[];
  showMembers?: boolean;
}

export function ResourcesTable({ title, resources, showMembers = false }: Readonly<ResourcesTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();

  const memberColumns: DataTableColumn<ResourceStatisticsRow>[] = [
    {
      id: 'members',
      header: t('columns.members'),
      sortable: true,
      sortValue: (row) => row.members,
      cell: (row) => formatNumber(row.members ?? 0),
    },
    {
      id: 'longest',
      header: t('columns.longestSession'),
      sortable: true,
      sortValue: (row) => row.longestSessionMinutes,
      cell: (row) => formatHours(row.longestSessionMinutes ?? 0),
    },
  ];
  const columns: DataTableColumn<ResourceStatisticsRow>[] = [
    {
      id: 'name',
      header: t('columns.resource'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => row.resourceName,
      cell: (row) => row.resourceName,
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
    ...(showMembers ? memberColumns : []),
  ];

  return (
    <DataTable<ResourceStatisticsRow>
      aria-label={title}
      columns={columns}
      rows={resources}
      getRowId={(row) => row.resourceId}
      search
      pageSize={10}
      urlPrefix="resources"
      defaultSort={{ column: 'hours', direction: 'descending' }}
      emptyMessage={t('empty')}
      data-cy="statistics-resources"
    />
  );
}
