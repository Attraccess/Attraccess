import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { HelperStatisticsDto, UserSummaryDto } from '@attraccess/react-query-client';
import { NarrowDetails } from './NarrowDetails';
import { peopleTablePrefix } from './filterParams';
import de from './de.json';
import en from './en.json';

interface HelpersTableProps {
  helpers: HelperStatisticsDto[];
  nameOf: (user: UserSummaryDto) => string;
  hideNames: boolean;
  /** Where a row leads; without it the rows are not clickable. */
  getRowHref?: (user: UserSummaryDto) => string | undefined;
}

export function HelpersTable({ helpers, nameOf, hideNames, getRowHref }: Readonly<HelpersTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();

  const columns: DataTableColumn<HelperStatisticsDto>[] = [
    {
      id: 'name',
      header: t('columns.member'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => nameOf(row.user),
      cell: (row) => (
        <>
          {nameOf(row.user)}
          <NarrowDetails
            className="@[28rem]:hidden"
            items={(['introductions', 'supervisedSessions', 'maintenances'] as const).map((key) => [
              t(`columns.${key}`),
              formatNumber(row[key]),
            ])}
          />
        </>
      ),
    },
    ...(['introductions', 'supervisedSessions', 'maintenances'] as const).map((key) => ({
      id: key,
      className: 'hidden @[28rem]:table-cell',
      header: t(`columns.${key}`),
      sortable: true,
      sortValue: (row: HelperStatisticsDto) => row[key],
      cell: (row: HelperStatisticsDto) => formatNumber(row[key]),
    })),
  ];

  const urlPrefix = peopleTablePrefix('helpers', hideNames);

  return (
    <DataTable<HelperStatisticsDto>
      // A new table for each prefix, so the search box does not keep a typed name.
      key={urlPrefix}
      aria-label={t('helpers.title')}
      columns={columns}
      rows={helpers}
      getRowId={(row) => row.user.id}
      search
      pageSize={10}
      urlPrefix={urlPrefix}
      emptyMessage={t('helpers.empty')}
      getRowHref={getRowHref && ((row) => getRowHref(row.user))}
      dependencies={[nameOf, getRowHref]}
      data-cy="statistics-helpers"
    />
  );
}
