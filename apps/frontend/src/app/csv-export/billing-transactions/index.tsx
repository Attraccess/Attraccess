import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { ExportProps as ExporterProps } from '../export-props';
import de from './de.json';
import en from './en.json';
import {
  BillingTransactionExportRowDto,
  CsvExportType,
  useGetBillingTransactionsInDateRangeInfinite,
  useGetBillingConfiguration,
} from '@attraccess/react-query-client';
import { CsvExportConfigContent } from '../export-config';
import { EXPORT_QUERY_OPTIONS } from '../export-config/query-options';
import { useFetchAllPages } from '../export-config/useFetchAllPages';
import { FieldDefinition, metadataFields } from '../export-config/csv';
import { useCallback, useMemo } from 'react';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';

export function BillingTransactionsExport(props: ExporterProps) {
  const { start, end } = props;

  const { t } = useTranslations({
    de,
    en,
  });

  const query = useGetBillingTransactionsInDateRangeInfinite(
    { query: { start: start.toISOString(), end: end.toISOString() } },
    undefined,
    EXPORT_QUERY_OPTIONS,
  );
  const { data, hasNextPage, refetch } = query;
  // Only fetch the remaining pages after the user clicked export.
  const fetchAll = useFetchAllPages(query);
  const fetchStatus = fetchAll.rowsStatus;

  const billingTransactions = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);

  const {
    data: billingConfiguration,
    status: billingConfigurationFetchStatus,
    refetch: refetchBillingConfiguration,
  } = useGetBillingConfiguration();

  // The page needs both queries, so Refresh also asks again for a configuration that failed to load.
  const refresh = useCallback(() => {
    void refetch();
    if (billingConfigurationFetchStatus === 'error') void refetchBillingConfiguration();
  }, [refetch, billingConfigurationFetchStatus, refetchBillingConfiguration]);

  const formatDateTimeFull = useDateTimeFormatter({ showDate: true, showTime: true, showSeconds: true });

  const columns = useMemo(() => {
    if (!billingConfiguration) {
      return [];
    }

    // Field keys are persisted in export templates: never rename an existing key.
    return [
      { label: t('columns.id'), key: 'id', getter: (item) => item.id.toString(), selectedByDefault: true },
      { label: t('columns.user'), key: 'user', getter: (item) => item.user?.username ?? '', selectedByDefault: true },
      {
        label: t('columns.userDisplayName'),
        key: 'userDisplayName',
        getter: (item) => (item.user ? formatUserDisplayName(item.user) : ''),
      },
      {
        label: t('columns.createdAt'),
        key: 'createdAt',
        getter: (item) => formatDateTimeFull(item.createdAt),
        selectedByDefault: true,
      },
      {
        label: t('columns.amount'),
        key: 'amount',
        getter: (item) => dbCurrencyToUserCurrency(item.amount, billingConfiguration.minorUnit),
        selectedByDefault: true,
      },
      { label: t('columns.initiator'), key: 'initiator', getter: (item) => item.initiator?.username },
      {
        label: t('columns.initiatorDisplayName'),
        key: 'initiatorDisplayName',
        getter: (item) => (item.initiator ? formatUserDisplayName(item.initiator) : ''),
      },
      {
        label: t('columns.resourceUsage'),
        key: 'resourceUsage',
        getter: (item) => item.resourceUsage?.resource?.name ?? '',
      },
      { label: t('columns.refundOf'), key: 'refundOf', getter: (item) => item.refundOfId?.toString() ?? '' },
      {
        label: t('columns.correctionOf'),
        key: 'correctionOf',
        getter: (item) => item.correctionOfId?.toString() ?? '',
      },
      {
        label: t('columns.externalReference'),
        key: 'externalReference',
        getter: (item) => item.externalReference,
        selectedByDefault: true,
      },
      { label: t('columns.status'), key: 'status', getter: (item) => item.status, selectedByDefault: true },
      {
        label: t('columns.items'),
        key: 'items',
        getter: (item) =>
          item.items
            .map(
              (item) =>
                `${item.quantity}x ${item.name} @ ${dbCurrencyToUserCurrency(item.unitPrice, billingConfiguration.minorUnit)}`,
            )
            .join(', '),
      },
      { label: t('columns.userId'), key: 'userId', getter: (item) => item.user?.id ?? item.userId },
      { label: t('columns.userEmail'), key: 'userEmail', getter: (item) => item.userEmail ?? '' },
      {
        label: t('columns.userExternalIdentifier'),
        key: 'userExternalIdentifier',
        getter: (item) => item.user?.externalIdentifier ?? '',
      },
      { label: t('columns.initiatorEmail'), key: 'initiatorEmail', getter: (item) => item.initiatorEmail ?? '' },
      ...metadataFields(
        billingTransactions,
        (item: BillingTransactionExportRowDto) => item.resourceUsage?.resource?.metadata,
        (key) => t('metadataField', { key }),
      ),
    ] as FieldDefinition<BillingTransactionExportRowDto>[];
  }, [t, billingConfiguration, formatDateTimeFull, billingTransactions]);
  const queryStatus = billingConfigurationFetchStatus === 'success' ? fetchStatus : billingConfigurationFetchStatus;

  return (
    <CsvExportConfigContent
      exportType={CsvExportType.BILLING_TRANSACTIONS}
      queryStatus={queryStatus}
      items={billingTransactions as BillingTransactionExportRowDto[]}
      totalCount={data?.pages.at(-1)?.total}
      refetch={refresh}
      fields={columns}
      filename="billing-transactions.csv"
      allPagesLoaded={!hasNextPage}
      fetchAll={fetchAll}
    />
  );
}
