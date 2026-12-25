// Columns of a transaction's line items: name, description, quantity, unit price and subtotal
// FEATURE: transaction details list the line items in receipt order
import { DataTableColumn, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatDurationMs, toExactCredits } from '@attraccess/shared';
import { BillingTransaction } from '@attraccess/react-query-client';
import {
  AllocationShareSummary,
  getItemAllocation,
  ItemAllocation,
} from '../../../../../components/allocationBreakdown';
import { useMeterValueFormatter } from '../../../../../hooks/useMeterValueFormatter';
import { useCreditsFormatter } from '../../../../../hooks/useCreditsFormatter';
import de from './de.json';
import en from './en.json';

type TransactionItem = NonNullable<BillingTransaction['items']>[number];

export interface TransactionItemRow {
  item: TransactionItem;
  isMeter: boolean;
  allocation: ItemAllocation | null;
  shared: ItemAllocation | null;
  label: string;
  value: string;
  notice: string | null;
  rate: string;
}

const NUMBER_CELL = 'min-w-0 px-2 text-right whitespace-normal wrap-anywhere';
// The amount headers are the longest words: these widths keep the German ones ("Summe", "Zwischensumme") in one piece.
const NUMBER_HEADER = 'px-1 whitespace-normal wrap-anywhere sm:px-2';

/** The rows of `transaction`'s items and the columns showing them; unsortable, as the receipt order matters. */
export function useTransactionItemsColumns(transaction: BillingTransaction, minorUnit: number) {
  const { t, tExists } = useTranslations({ en, de });
  const formatMeterValue = useMeterValueFormatter();
  const formatCredits = useCreditsFormatter(minorUnit);

  const rows: TransactionItemRow[] = (transaction.items ?? []).map((item) => {
    const isMeter = item.meterCreditsPerUnit != null || item.meterQuantity != null;
    const allocation = getItemAllocation(item);
    // A pending share has no segments yet: it is charged later, so nothing is shown as shared.
    const shared = allocation && !allocation.pending ? allocation : null;
    const rate = formatCredits(item.meterCreditsPerUnit ?? 0);
    return {
      item,
      isMeter,
      allocation,
      shared,
      label: !isMeter && tExists('items.system.' + item.name) ? t('items.system.' + item.name) : item.name,
      value: allocation?.pending
        ? t('items.pending')
        : item.meterQuantity == null
          ? t('items.unavailable')
          : formatMeterValue(item.meterQuantity),
      notice: !isMeter
        ? null
        : allocation?.pending
          ? t('items.meterPending', { rate })
          : item.meterQuantity == null
            ? t('items.meterUnavailable', { rate })
            : null,
      rate,
    };
  });
  const columns: DataTableColumn<TransactionItemRow>[] = [
    {
      id: 'name',
      header: t('items.columns.name'),
      isRowHeader: true,
      headerClassName: 'w-[35%] px-2 sm:w-[22%] sm:px-4',
      // Narrower padding on phones: the column also holds the notice of a meter item.
      cellClassName: 'min-w-0 px-2 whitespace-normal wrap-anywhere sm:px-4',
      cell: ({ item, isMeter, shared, label, notice }) => (
        <>
          <div className="font-medium">{label}</div>
          <div className="text-tiny text-default-500 sm:hidden">{notice ?? item.description}</div>
          {item.externalReference && !isMeter && (
            <div className="text-tiny text-default-400">{item.externalReference}</div>
          )}
          {shared && (
            <AllocationShareSummary
              allocation={shared}
              formatMeterValue={formatMeterValue}
              shareValue={shared.kind === 'operating-time' ? String(item.durationMs ?? '') || null : item.meterQuantity}
            />
          )}
        </>
      ),
    },
    {
      id: 'description',
      header: t('items.columns.description'),
      className: 'hidden sm:table-cell',
      headerClassName: 'w-[27%] md:w-[22%]',
      cellClassName: 'min-w-0 whitespace-normal wrap-anywhere',
      cell: ({ item, isMeter, shared, value, notice, rate }) =>
        notice ??
        (!isMeter
          ? item.description
          : shared
            ? t('items.meterSharedDescription', { rate })
            : t('items.meterDescription', { value, rate })),
    },
    {
      id: 'quantity',
      header: t('items.columns.quantity'),
      // Holds words as well as numbers: "Pending", "Unavailable", "Ausstehend".
      headerClassName: 'w-[25%] sm:w-[19%] md:w-[20%]',
      cellClassName: NUMBER_CELL,
      cell: ({ item, isMeter, shared, value }) =>
        isMeter
          ? value
          : shared?.kind === 'operating-time' && item.durationMs != null
            ? formatDurationMs(item.durationMs)
            : item.quantity,
    },
    {
      id: 'unitPrice',
      header: (
        <>
          <span className="md:hidden">{t('items.columns.rateShort')}</span>
          <span className="hidden md:inline">{t('items.columns.unitPrice')}</span>
        </>
      ),
      headerClassName: `w-[20%] sm:w-[15%] md:w-[16%] ${NUMBER_HEADER}`,
      cellClassName: NUMBER_CELL,
      // A shared running-time charge is a sum of rounded segment shares: it has no single rate.
      cell: ({ item, isMeter, shared, rate }) =>
        isMeter ? rate : shared?.kind === 'operating-time' ? '—' : formatCredits(item.unitPrice),
    },
    {
      id: 'subtotal',
      header: (
        <>
          <span className="md:hidden">{t('items.columns.totalShort')}</span>
          <span className="hidden md:inline">{t('items.columns.subtotal')}</span>
        </>
      ),
      headerClassName: `w-[20%] sm:w-[17%] md:w-[20%] ${NUMBER_HEADER}`,
      cellClassName: NUMBER_CELL,
      cell: ({ item }) => formatCredits(toExactCredits(item.unitPrice) * toExactCredits(item.quantity)),
    },
  ];

  return { rows, columns, formatMeterValue, formatCredits };
}
