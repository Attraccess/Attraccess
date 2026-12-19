import { applyBillingFactor, toExactCredits } from './currency';

/** Prices and item unit prices are in minor units; the minutes may be fractional and are rounded up. */
export interface ExampleSessionChargeInput {
  perUse: number;
  perMinute: number;
  perOperatingMinute: number;
  items: readonly { unitPrice: number; quantity: number }[];
  sessionMinutes: number;
  operatingMinutes: number;
  billingFactor: number;
}

/** In minor units. */
export interface ExampleSessionCharge {
  gross: number;
  /** What the billing factor takes off (negative when it adds). */
  discount: number;
  amount: number;
}

/** The "set additional items" flow node bills only whole unit prices and positive whole quantities. */
function isBillableItem({ unitPrice, quantity }: { unitPrice: number; quantity: number }): boolean {
  return Number.isSafeInteger(unitPrice) && Number.isSafeInteger(quantity) && quantity > 0;
}

function startedWholeMinutes(minutes: number): bigint {
  return BigInt(Math.max(0, Math.ceil(Number.isFinite(minutes) ? minutes : 0)));
}

/**
 * What an unsplit session of the given length would charge a user with the given billing factor, rounded like
 * settlement. Meter charges are not part of it, nor are items the flow would refuse to bill. Null when the charge is
 * past the billing range: an example must not crash the resource page.
 */
export function exampleSessionCharge(input: ExampleSessionChargeInput): ExampleSessionCharge | null {
  try {
    const items = input.items
      .filter(isBillableItem)
      .reduce((sum, item) => sum + toExactCredits(item.unitPrice) * toExactCredits(item.quantity), BigInt(0));
    const gross =
      toExactCredits(input.perUse) +
      toExactCredits(input.perMinute) * startedWholeMinutes(input.sessionMinutes) +
      toExactCredits(input.perOperatingMinute) * startedWholeMinutes(input.operatingMinutes) +
      items;
    const { amount, discount } = applyBillingFactor(gross, input.billingFactor);
    return { gross: Number(gross), discount, amount };
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
