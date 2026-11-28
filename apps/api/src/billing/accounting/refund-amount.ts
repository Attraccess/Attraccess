/**
 * The signed amount of a refund of `amount` (a positive magnitude) against a transaction of `originalAmount` that
 * already has refunds of `alreadyRefunded` (summed magnitudes), or null when the refunds together would exceed the
 * original's absolute amount. A refund carries the opposite sign of the original. Both ledger stores use this rule.
 */
export function signedRefundAmount(originalAmount: number, alreadyRefunded: number, amount: number): number | null {
  if (alreadyRefunded + amount > Math.abs(originalAmount)) {
    return null;
  }
  return originalAmount > 0 ? -amount : amount;
}
