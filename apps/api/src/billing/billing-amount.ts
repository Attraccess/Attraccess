import { BadRequestException } from '@nestjs/common';

/**
 * The largest absolute amount, in currency minor units, one billing transaction may carry (10,000,000.00 in a
 * currency with two decimals). It stays far below `Number.MAX_SAFE_INTEGER`, so every stored amount, and the audit
 * event that describes it, is an exact integer.
 */
export const MAX_BILLING_AMOUNT = 1_000_000_000;

/** Rejects an amount that is not an integer of minor units within ±{@link MAX_BILLING_AMOUNT} with a 400. */
export function assertBillingAmount(amount: number): void {
  if (!Number.isInteger(amount)) {
    throw new BadRequestException('Amount must be an integer (multiply by currency minor unit)');
  }
  if (!Number.isSafeInteger(amount) || Math.abs(amount) > MAX_BILLING_AMOUNT) {
    throw new BadRequestException(`Amount must be between -${MAX_BILLING_AMOUNT} and ${MAX_BILLING_AMOUNT}`);
  }
}
