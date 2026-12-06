import { useQueryClient } from '@tanstack/react-query';
import { UseGetCurrentKeyFn, type GetCurrentResponse } from '@attraccess/react-query-client';

/**
 * Whether the signed-in user may open the license settings (`system.settings.manage`). Reads the cached current user
 * instead of `useAuth`, which itself shows toasts: the license toast must not import it back. Signed out is false.
 */
export function useCanManageSettings(): boolean {
  const queryClient = useQueryClient();
  const user = queryClient.getQueryData<GetCurrentResponse | null>(UseGetCurrentKeyFn());
  return user?.effectivePermissions?.includes('system.settings.manage') ?? false;
}
