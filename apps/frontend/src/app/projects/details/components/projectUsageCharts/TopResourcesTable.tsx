// The top resources of a project as a table under their chart, in the chart's ranking
// FEATURE: project usage statistics show which resources the project used most
import { DataTable, DataTableColumn, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import { HOURS_FORMAT } from '../../../../../utils/hours';
import en from './en.json';
import de from './de.json';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';

export interface TopResourceRow {
  resourceId: number;
  resourceName: string;
  sessions: number;
  personHours: number;
  machineHours: number;
  spend: number;
}

interface TopResourcesTableProps {
  resources: TopResourceRow[];
  /** The billing currency and its minor unit; without them the spend shows as a plain number. */
  currency?: { code: string; minorUnit: number };
}

/** Not sortable: the rows follow the chart's ranking above it. */
export function TopResourcesTable({ resources, currency }: Readonly<TopResourcesTableProps>) {
  const { t } = useTranslations({ en, de });
  const hasBilling = useModuleLicense('billing').status === 'licensed';
  const formatNumber = useNumberFormatter();
  const formatHours = useNumberFormatter(HOURS_FORMAT);

  const columns: DataTableColumn<TopResourceRow>[] = [
    {
      id: 'resource',
      header: t('charts.topResources.columns.resource'),
      isRowHeader: true,
      cell: (resource) => resource.resourceName,
    },
    {
      id: 'sessions',
      header: t('charts.topResources.columns.sessions'),
      cell: (resource) => formatNumber(resource.sessions),
    },
    {
      id: 'personHours',
      header: t('charts.topResources.columns.personHours'),
      cell: (resource) => formatHours(resource.personHours),
    },
    {
      id: 'machineHours',
      header: t('charts.topResources.columns.machineHours'),
      cell: (resource) => formatHours(resource.machineHours),
    },
    {
      id: 'spend',
      header: t('charts.topResources.columns.spend'),
      cell: (resource) =>
        currency
          ? `${currency.code} ${formatNumber(dbCurrencyToUserCurrency(resource.spend, currency.minorUnit))}`
          : formatNumber(resource.spend),
    },
  ];

  return (
    <DataTable<TopResourceRow>
      aria-label={t('charts.topResources.table.ariaLabel')}
      columns={hasBilling ? columns : columns.filter((column) => column.id !== 'spend')}
      rows={resources}
      getRowId={(resource) => resource.resourceId}
      getRowHref={(resource) => `/resources/${resource.resourceId}`}
    />
  );
}
