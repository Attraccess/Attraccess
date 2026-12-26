import { useGetBillingConfiguration, useGetBillingTransaction } from '@attraccess/react-query-client';
import { useAuth } from '../../../../../../hooks/useAuth';

interface Props {
  children: React.ReactNode;
  /** The owner of the transaction: a billing manager refunds transactions of other users. */
  userId: number;
  transactionId: number;
}

/** Shows its children, the refund action, only to someone who may refund and while something is left to refund. */
export function RefundGate(props: Readonly<Props>) {
  const { children, userId, transactionId } = props;
  const { hasPermission } = useAuth();
  const canRefund = hasPermission('billing.manage');

  // Only billing managers see the refund action, so nobody else loads the transaction for it.
  const { data: transaction } = useGetBillingTransaction({ path: { userId, transactionId } }, undefined, {
    enabled: canRefund,
  });
  const { data: configuration } = useGetBillingConfiguration();

  if (!canRefund || !configuration || !transaction?.refundableAmount) {
    return null;
  }

  return children;
}
