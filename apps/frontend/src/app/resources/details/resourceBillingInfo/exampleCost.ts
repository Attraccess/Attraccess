import { dbCurrencyToUserCurrency } from '@attraccess/shared';
import { ResourceBilling } from './useResourceBilling';

/** What a session of the given length would cost, without meter charges. */
export function exampleCost(billing: ResourceBilling, sessionMinutes: number, operatingMinutes: number): number {
  if (billing.currency === undefined) return 0;
  const items = billing.additionalItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return (
    billing.perUse +
    billing.perMinute * Math.ceil(sessionMinutes) +
    billing.perOperatingMinute * Math.ceil(operatingMinutes) +
    dbCurrencyToUserCurrency(items, billing.minorUnit)
  );
}
