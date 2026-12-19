import { dbCurrencyToUserCurrency, exampleSessionCharge } from '@attraccess/shared';
import { ResourceBilling } from './useResourceBilling';

/**
 * What a session of the given length would cost the user with the given billing factor, in the user currency and
 * without meter charges. Null when it is past the billing range.
 */
export function exampleCost(
  billing: ResourceBilling,
  sessionMinutes: number,
  operatingMinutes: number,
  billingFactor: number,
): number | null {
  if (billing.currency === undefined) return 0;
  const charge = exampleSessionCharge({
    ...billing.rawPrices,
    items: billing.additionalItems,
    sessionMinutes,
    operatingMinutes,
    billingFactor,
  });
  return charge && dbCurrencyToUserCurrency(charge.amount, billing.minorUnit);
}
