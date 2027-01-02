/**
 * How much of a completed transaction of `originalAmount` is still refundable, as a positive magnitude, after refunds
 * of `alreadyRefunded` (summed magnitudes). The suggestion to clients and the refusal below share this.
 */
export function remainingRefundAmount(originalAmount: number, alreadyRefunded: number): number {
  return Math.max(0, Math.abs(originalAmount) - alreadyRefunded);
}

/**
 * The signed amount of a refund of `amount` (a positive magnitude) against a transaction of `originalAmount` that
 * already has refunds of `alreadyRefunded` (summed magnitudes), or null when the refunds together would exceed the
 * original's absolute amount. A refund carries the opposite sign of the original. Both ledger stores use this rule.
 */
export function signedRefundAmount(originalAmount: number, alreadyRefunded: number, amount: number): number | null {
  if (amount > remainingRefundAmount(originalAmount, alreadyRefunded)) {
    return null;
  }
  return originalAmount > 0 ? -amount : amount;
}
