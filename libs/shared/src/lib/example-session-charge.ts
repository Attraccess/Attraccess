import { applyBillingFactor, toExactCredits } from './currency';

export interface ExampleSessionChargeInput {
  /** All prices in minor units. */
  perUse: number;
  perMinute: number;
  perOperatingMinute: number;
  items: readonly { unitPrice: number; quantity: number }[];
  sessionMinutes: number;
  operatingMinutes: number;
  billingFactor: number;
}

function startedWholeMinutes(minutes: number): bigint {
  return BigInt(Math.max(0, Math.ceil(Number.isFinite(minutes) ? minutes : 0)));
}

/**
 * What an unsplit session of the given length would charge a user with the given billing factor, in minor units and
 * rounded like settlement. Meter charges are not part of it.
 */
export function exampleSessionCharge(input: ExampleSessionChargeInput): {
  gross: number;
  discount: number;
  amount: number;
} {
  const items = input.items.reduce(
    (sum, item) => sum + toExactCredits(item.unitPrice) * toExactCredits(item.quantity),
    BigInt(0),
  );
  const gross =
    toExactCredits(input.perUse) +
    toExactCredits(input.perMinute) * startedWholeMinutes(input.sessionMinutes) +
    toExactCredits(input.perOperatingMinute) * startedWholeMinutes(input.operatingMinutes) +
    items;
  const { amount, discount } = applyBillingFactor(gross, input.billingFactor);
  return { gross: Number(gross), discount, amount };
}
