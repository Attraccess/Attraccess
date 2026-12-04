import { DataTable, useTranslations } from '@attraccess/plugins-frontend-ui';
import { toExactCredits } from '@attraccess/shared';
import { BillingTransaction } from '@attraccess/react-query-client';
import { useMemo } from 'react';
import { AllocationBreakdown } from '../../../../../components/allocationBreakdown';
import { TransactionItemRow, useTransactionItemsColumns } from './useTransactionItemsColumns';
import de from './de.json';
import en from './en.json';

interface TransactionItemsTableProps {
  transaction: BillingTransaction;
  /** The billing currency's minor unit, from the configuration the details modal already loaded. */
  minorUnit: number;
}

/** The line items of a transaction with totals and the allocation breakdown of shared meters. */
export function TransactionItemsTable({ transaction, minorUnit }: Readonly<TransactionItemsTableProps>) {
  const { t } = useTranslations({ en, de });
  const { rows, columns, formatMeterValue, formatCredits } = useTransactionItemsColumns(transaction, minorUnit);

  const totalItemsAmount = useMemo(() => {
    if (!transaction.items) return BigInt(0);
    const items = Array.isArray(transaction.items) ? transaction.items : [transaction.items];
    return items.reduce((sum, item) => sum + toExactCredits(item.unitPrice) * toExactCredits(item.quantity), BigInt(0));
  }, [transaction]);

  return (
    <div>
      <div className="mb-2 font-semibold">{t('items.title')}</div>
      {/* Receipt order: the line items are not sortable. */}
      <DataTable<TransactionItemRow>
        aria-label="Transaction items"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.item.id}
        contentProps={{ className: 'w-full table-fixed' }}
        emptyContent={t('items.empty')}
      />
      <div className="mt-2 flex justify-end text-small text-default-500">
        <div>
          {t('items.total')}: <span className="font-semibold text-foreground">{formatCredits(totalItemsAmount)}</span>
        </div>
      </div>
      <AllocationBreakdown
        entries={rows.flatMap(({ item, shared, label }) =>
          shared ? [{ id: item.id, name: label, allocation: shared }] : [],
        )}
        formatMeterValue={formatMeterValue}
        formatCredits={formatCredits}
      />
    </div>
  );
}
