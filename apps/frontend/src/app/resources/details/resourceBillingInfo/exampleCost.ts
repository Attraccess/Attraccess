import { dbCurrencyToUserCurrency, exampleSessionCharge } from '@attraccess/shared';
import { ResourceBilling } from './useResourceBilling';

/**
 * What a session of the given length would cost the user with the given billing factor (100 when unknown), in the
 * user currency and without meter charges.
 */
export function exampleCost(
  billing: ResourceBilling,
  sessionMinutes: number,
  operatingMinutes: number,
  billingFactor = 100,
): number {
  if (billing.currency === undefined) return 0;
  const { amount } = exampleSessionCharge({
    ...billing.rawPrices,
    items: billing.additionalItems,
    sessionMinutes,
    operatingMinutes,
    billingFactor,
  });
  return dbCurrencyToUserCurrency(amount, billing.minorUnit);
}
