import { useModuleLicense } from './useModuleLicense';

/**
 * Whether prices, balances and payments must not be shown because an administrator hid them. For places that show costs
 * without a license check. Also true until the license is known, so a hidden amount never flashes up.
 */
export function useIsBillingHidden(): boolean {
  const { status } = useModuleLicense('billing');
  return status === 'hidden' || status === 'loading';
}
