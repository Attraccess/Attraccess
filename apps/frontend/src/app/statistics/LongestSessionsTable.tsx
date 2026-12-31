import { ReactNode } from 'react';
import { DataTable, DataTableColumn, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { LongestSessionDto, UserSummaryDto } from '@attraccess/react-query-client';
import { useHours } from '../../hooks/useHours';
import { NarrowDetails } from './NarrowDetails';
import de from './de.json';
import en from './en.json';

interface LongestSessionsTableProps {
  sessions: LongestSessionDto[];
  nameOf: (user: UserSummaryDto) => string;
  /** Not needed when all sessions are one person's. */
  showMember: boolean;
}

/** Not sortable: the order is the ranking. */
export function LongestSessionsTable({ sessions, nameOf, showMember }: Readonly<LongestSessionsTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const formatHours = useHours();

  const columns: DataTableColumn<LongestSessionDto>[] = [
    { id: 'duration', header: t('columns.duration'), cell: (row) => formatHours(row.minutes) },
    {
      id: 'resource',
      header: t('columns.resource'),
      isRowHeader: true,
      cell: (row) => (
        <>
          {row.resourceName}
          <NarrowDetails
            className="@[30rem]:hidden"
            items={[
              ...(showMember ? [[t('columns.member'), nameOf(row.user)] as [string, ReactNode]] : []),
              [t('columns.date'), formatDate(row.startTime)],
            ]}
          />
        </>
      ),
    },
    ...(showMember
      ? [
          {
            id: 'member',
            className: 'hidden @[30rem]:table-cell',
            header: t('columns.member'),
            cell: (row: LongestSessionDto) => nameOf(row.user),
          },
        ]
      : []),
    {
      id: 'date',
      className: 'hidden @[30rem]:table-cell',
      header: t('columns.date'),
      cell: (row) => formatDate(row.startTime),
    },
  ];

  return (
    <DataTable<LongestSessionDto>
      aria-label={t('longest.title')}
      columns={columns}
      rows={sessions}
      getRowId={(row) => `${row.resourceId}-${row.user.id}-${row.startTime}`}
      emptyMessage={t('empty')}
      dependencies={[nameOf]}
      data-cy="statistics-longest"
    />
  );
}
