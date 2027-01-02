import { useOverlayState } from '@heroui/react';
import { RefundDrawer } from './RefundDrawer';
import { RefundGate } from './RefundGate';

interface Props {
  children: (onOpen: () => void) => React.ReactNode;
  /** The owner of the transaction: a billing manager refunds transactions of other users. */
  userId: number;
  transactionId: number;
}

/** A refund action with its drawer, for a place that stays mounted while the drawer is open. */
export function RefundModal(props: Readonly<Props>) {
  const { children, userId, transactionId } = props;
  const { open, isOpen, setOpen } = useOverlayState();

  return (
    <>
      <RefundGate userId={userId} transactionId={transactionId}>
        {children(open)}
      </RefundGate>
      <RefundDrawer isOpen={isOpen} onOpenChange={setOpen} userId={userId} transactionId={transactionId} />
    </>
  );
}
