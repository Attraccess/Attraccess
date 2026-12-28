import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { HelperStatisticsDto, UserSummaryDto } from '@attraccess/react-query-client';
import de from './de.json';
import en from './en.json';

interface HelpersTableProps {
  helpers: HelperStatisticsDto[];
  nameOf: (user: UserSummaryDto) => string;
}

export function HelpersTable({ helpers, nameOf }: Readonly<HelpersTableProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();

  const columns: DataTableColumn<HelperStatisticsDto>[] = [
    {
      id: 'name',
      header: t('columns.member'),
      isRowHeader: true,
      sortable: true,
      sortValue: (row) => nameOf(row.user),
      cell: (row) => nameOf(row.user),
    },
    ...(['introductions', 'supervisedSessions', 'maintenances'] as const).map((key) => ({
      id: key,
      header: t(`columns.${key}`),
      sortable: true,
      sortValue: (row: HelperStatisticsDto) => row[key],
      cell: (row: HelperStatisticsDto) => formatNumber(row[key]),
    })),
  ];

  return (
    <DataTable<HelperStatisticsDto>
      aria-label={t('helpers.title')}
      columns={columns}
      rows={helpers}
      getRowId={(row) => row.user.id}
      pageSize={10}
      urlPrefix="helpers"
      emptyMessage={t('empty')}
      dependencies={[nameOf]}
      data-cy="statistics-helpers"
    />
  );
}
