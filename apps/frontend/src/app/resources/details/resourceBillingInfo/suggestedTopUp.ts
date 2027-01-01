import { exampleCost } from './exampleCost';
import type { ResourceBilling } from './useResourceBilling';

/** What is proposed for a top-up when the balance is too low: a short session at the plain prices (ATT-1525). */
export const suggestedTopUp = (billing: ResourceBilling): number =>
  Math.ceil(exampleCost(billing, 10, 10, 100) ?? 0) || 10;
