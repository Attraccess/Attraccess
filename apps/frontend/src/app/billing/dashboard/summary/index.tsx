import {
  DataTable,
  DateTimeDisplay,
  PageHeader,
  type ServerDataTableColumn,
  TableRowActions,
  useServerTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Chip, cn, Skeleton, Spinner, useOverlayState } from '@heroui/react';
import { CreditCardIcon, RotateCcwIcon } from 'lucide-react';
import { TransactionDetailsModal } from './transactionDetailsModal/index';
import { RefundDrawer } from './transactionDetailsModal/refund/RefundDrawer';
import { RefundGate } from './transactionDetailsModal/refund/RefundGate';
import { useCreditsFormatter } from '../../../../hooks/useCreditsFormatter';
import de from './de.json';
import en from './en.json';
import { useAuth } from '../../../../hooks/useAuth';
import {
  BillingTransaction,
  BillingTransactionSortField,
  BillingTransactionStatus,
  GetBillingTransactionsResponse,
  useGetBillingBalance,
  useGetBillingConfiguration,
  useGetBillingTransactions,
} from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { useCallback, useMemo, useState } from 'react';

/** Who made a manual transaction, as display name; empty when the initiator was not loaded. */
function initiatorDisplayName(transaction: BillingTransaction): string {
  return transaction.initiator ? formatUserDisplayName(transaction.initiator) : '';
}

/** The chip color of a transaction's status. */
function statusColor(status: BillingTransaction['status']) {
  switch (status) {
    case BillingTransactionStatus.PENDING:
      return 'warning';
    case BillingTransactionStatus.COMPLETED:
      return 'success';
    case BillingTransactionStatus.FAILED:
      return 'danger';
    default:
      return 'default';
  }
}

export interface Props {
  className?: string;
  transactionsPerPage?: number;
  userId?: number;
  isDisabled?: boolean;
}

export function SummaryCard(props: Props) {
  const { className, transactionsPerPage = 5, userId: userIdFromProps, isDisabled } = props;
  const { t } = useTranslations({ en, de });

  const { user: currentUser, hasPermission } = useAuth();
  const canRefund = hasPermission('billing.manage');

  // The refund drawer is outside the table: a reload can move its row to another page while it is open.
  const refundDrawer = useOverlayState();
  const [refundTarget, setRefundTarget] = useState<{ userId: number; transactionId: number }>();

  const userId = useMemo(() => userIdFromProps ?? currentUser?.id, [userIdFromProps, currentUser]);

  const { data: configuration } = useGetBillingConfiguration();
  const { data: balance, isLoading: isLoadingBalance } = useGetBillingBalance(
    { path: { userId: userId ?? 0 } },
    undefined,
    {
      enabled: !!userId && !isDisabled,
    },
  );

  const formatCredits = useCreditsFormatter(configuration?.minorUnit ?? 2);

  // The sortable columns' ids are the transaction list API's sort fields; cells run once the rows below loaded.
  const columns: ServerDataTableColumn<BillingTransaction, `${BillingTransactionSortField}`>[] = [
    {
      id: 'id',
      header: t('transactions.table.columns.id'),
      isRowHeader: true,
      sortable: true,
      cell: (transaction) => transaction.id,
    },
    {
      id: 'createdAt',
      header: t('transactions.table.columns.dateTime'),
      sortable: true,
      cellClassName: 'whitespace-nowrap',
      cell: (transaction) => <DateTimeDisplay date={transaction.createdAt} />,
    },
    {
      id: 'status',
      header: t('transactions.table.columns.status'),
      sortable: true,
      cell: (transaction) => (
        <Chip color={statusColor(transaction.status)}>
          {t('transactions.table.cells.status.' + transaction.status)}
        </Chip>
      ),
    },
    {
      id: 'details',
      header: t('transactions.table.columns.details'),
      headerClassName: 'w-full',
      cellClassName: 'max-w-[200px] overflow-hidden text-ellipsis whitespace-nowrap',
      cell: (transaction) => getDetailsCellContent(transaction),
    },
    {
      id: 'amount',
      header: t('transactions.table.columns.amount'),
      sortable: true,
      cell: (transaction) => (
        <span className={cn(transaction.amount < 0 ? 'text-danger' : 'text-success')}>
          {transaction.amount > 0 && '+'}
          {formatCredits(transaction.amount)}
        </span>
      ),
    },
  ];

  if (canRefund) {
    columns.push({
      id: 'actions',
      header: null,
      isActions: true,
      // Only a completed transaction can be refunded.
      cell: (transaction) =>
        transaction.status === BillingTransactionStatus.COMPLETED ? (
          <RefundGate userId={userId ?? transaction.userId} transactionId={transaction.id}>
            <TableRowActions
              itemName={`#${transaction.id}`}
              actions={[
                {
                  key: 'refund',
                  label: t('transactions.table.actions.refund') as string,
                  icon: RotateCcwIcon,
                  tone: 'danger',
                  onPress: () => {
                    setRefundTarget({ userId: userId ?? transaction.userId, transactionId: transaction.id });
                    refundDrawer.open();
                  },
                },
              ]}
            />
          </RefundGate>
        ) : null,
    });
  }

  const {
    result: { data: transactions },
    tableProps,
  } = useServerTableQuery(useGetBillingTransactions<GetBillingTransactionsResponse>, {
    columns,
    prefix: 'transactions',
    defaultSort: { column: 'createdAt', direction: 'descending' },
    pageSize: transactionsPerPage,
    path: { userId: userId ?? 0 },
    queryOptions: { enabled: !!userId && !isDisabled },
    errorMessage: { title: t('transactions.loadError') },
  });

  const getDetailsCellContent = useCallback(
    (transaction: BillingTransaction, skipNested = false): string => {
      let type: string;
      let details = {} as Record<string, unknown>;

      if (transaction.refundOfId) {
        const originalTransaction = transactions?.data?.find((t) => t.id === transaction.refundOfId);
        let originalDetails = '';

        if (originalTransaction) {
          if (!skipNested) {
            // One level of nesting: get a proper string for the original
            originalDetails = getDetailsCellContent(originalTransaction, true);
          } else {
            // Skip deeper recursion but still provide a human-friendly label
            if (originalTransaction.resourceUsageId) {
              const tmp = t('transactions.table.cells.details.resourceUsage', {
                resourceUsage: originalTransaction.resourceUsage,
              }) as string;
              originalDetails = tmp;
            } else if (originalTransaction.initiatorId) {
              const tmp = t('transactions.table.cells.details.manual', {
                initiatorName: initiatorDisplayName(originalTransaction),
              }) as string;
              originalDetails = tmp;
            } else if (originalTransaction.externalReference?.startsWith('sumup_topup_transaction')) {
              originalDetails = t('transactions.table.cells.details.sumup:topup') as string;
            } else if (originalTransaction.refundOfId) {
              // Show a compact refund label without further nesting
              originalDetails = t('transactions.table.cells.details.refund', {
                originalDetails: '',
                originalId: originalTransaction.refundOfId,
              }) as string;
            } else {
              originalDetails = t('transactions.table.cells.details.unknown') as string;
            }
          }
        }

        type = 'refund';
        details = {
          originalDetails,
          // Fallback to the known id even if the original transaction object isn't loaded
          originalId: originalTransaction?.id ?? transaction.refundOfId,
        };
      } else if (transaction.correctionOfId) {
        type = 'correction';
        details = { originalId: transaction.correctionOfId };
      } else if (transaction.resourceUsageId) {
        type = 'resourceUsage';
        details = { resourceUsage: transaction.resourceUsage };
      } else if (transaction.initiatorId) {
        type = 'manual';
        details = { initiatorName: initiatorDisplayName(transaction) };
      } else if (transaction.externalReference?.startsWith('sumup_topup_transaction')) {
        type = 'sumup:topup';
      } else {
        console.error('Unknown transaction type', transaction);
        type = 'unknown';
        details = { transaction };
      }

      return t('transactions.table.cells.details.' + type, details) as string;
    },
    [t, transactions],
  );

  const [openedTransactionId, setOpenedTransactionId] = useState<number | undefined>(undefined);
  const [isOpenDetails, setIsOpenDetails] = useState(false);

  const openDetails = useCallback((transactionId: number) => {
    setOpenedTransactionId(transactionId);
    setIsOpenDetails(true);
  }, []);

  if (!configuration) {
    return <Skeleton className="h-10 w-full" />;
  }

  return (
    <div className={cn('w-full flex flex-col gap-6', className)}>
      <PageHeader title={t('title')} noMargin icon={<CreditCardIcon />} />

      {isLoadingBalance ? (
        <Spinner />
      ) : (
        <p className="text-2xl font-bold">
          {t('balance', {
            balance: formatCredits(balance?.value ?? 0),
            currency: configuration.currency,
          })}
        </p>
      )}

      <DataTable<BillingTransaction>
        {...tableProps}
        aria-label={t('transactions.table.ariaLabel')}
        columns={columns}
        rowProps={(transaction) => ({ onAction: () => openDetails(transaction.id) })}
        loadingLabel={t('transactions.table.loading') as string}
        emptyMessage={t('transactions.table.empty') as string}
      />

      {refundTarget && (
        <RefundDrawer
          key={refundTarget.transactionId}
          isOpen={refundDrawer.isOpen}
          onOpenChange={refundDrawer.setOpen}
          userId={refundTarget.userId}
          transactionId={refundTarget.transactionId}
        />
      )}

      {openedTransactionId && userId && (
        <TransactionDetailsModal
          userId={userId}
          transactionId={openedTransactionId}
          isOpen={isOpenDetails}
          onClose={() => setIsOpenDetails(false)}
        />
      )}
    </div>
  );
}
