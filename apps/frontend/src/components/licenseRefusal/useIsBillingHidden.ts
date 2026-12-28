import { useModuleLicense } from './useModuleLicense';

/** Whether an administrator hid prices, balances and payments. For places that show costs without a license check. */
export function useIsBillingHidden(): boolean {
  return useModuleLicense('billing').status === 'hidden';
}
