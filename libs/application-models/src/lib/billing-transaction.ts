export enum BillingTransactionStatus {
  Pending = 'pending',
  Completed = 'completed',
  Failed = 'failed',
}

/** Fields a user's billing transactions can be sorted by; newest `createdAt` first is the default order. */
export const BILLING_TRANSACTION_SORT_FIELDS = ['id', 'createdAt', 'status', 'amount'] as const;
export type BillingTransactionSortField = (typeof BILLING_TRANSACTION_SORT_FIELDS)[number];
