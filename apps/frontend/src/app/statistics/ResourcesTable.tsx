import { ReactNode } from 'react';
import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceUsageStatisticsDto } from '@attraccess/react-query-client';
import { useHours } from '../../hooks/useHours';
import { NarrowDetails } from './NarrowDetails';
import { TABLE_PREFIX } from './filterParams';
import de from './de.json';
import en from './en.json';

interface ResourcesTableProps {
  title: string;
  resources: ResourceUsageStatisticsDto[];
  /** How many people used a resource; not for the figures of one person. */
  showMembers: boolean;
  getRowHref: (resourceId: number) => string;
}

export function ResourcesTable({ title, resources, showMembers, getRowHref }: Readonly<ResourcesTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();

  const columns: DataTableColumn<ResourceUsageStatisticsDto>[] = [
    {
      id: 'name',
      header: t('columns.resource'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => row.resourceName,
      cell: (row) => (
        <>
          {row.resourceName}
          <NarrowDetails
            className="@[32rem]:hidden"
            items={[
              [t('columns.sessions'), formatNumber(row.sessions)],
              ...(showMembers ? [[t('columns.members'), formatNumber(row.members)] as [string, ReactNode]] : []),
              [t('columns.longestSession'), formatHours(row.longestSessionMinutes)],
            ]}
          />
        </>
      ),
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
      className: 'hidden @[32rem]:table-cell',
      header: t('columns.sessions'),
      sortable: true,
      sortValue: (row) => row.sessions,
      cell: (row) => formatNumber(row.sessions),
    },
    ...(showMembers
      ? [
          {
            id: 'members',
            className: 'hidden @[32rem]:table-cell',
            header: t('columns.members'),
            sortable: true,
            sortValue: (row: ResourceUsageStatisticsDto) => row.members,
            cell: (row: ResourceUsageStatisticsDto) => formatNumber(row.members),
          },
        ]
      : []),
    {
      id: 'longest',
      className: 'hidden @[32rem]:table-cell',
      header: t('columns.longestSession'),
      sortable: true,
      sortValue: (row) => row.longestSessionMinutes,
      cell: (row) => formatHours(row.longestSessionMinutes),
    },
  ];

  return (
    <DataTable<ResourceUsageStatisticsDto>
      aria-label={title}
      columns={columns}
      rows={resources}
      getRowId={(row) => row.resourceId}
      search
      pageSize={10}
      urlPrefix={TABLE_PREFIX.resources}
      defaultSort={{ column: 'hours', direction: 'descending' }}
      emptyMessage={t('empty')}
      getRowHref={(row) => getRowHref(row.resourceId)}
      dependencies={[getRowHref]}
      data-cy="statistics-resources"
    />
  );
}
