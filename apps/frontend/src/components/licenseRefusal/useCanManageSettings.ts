import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UseGetCurrentKeyFn, type GetCurrentResponse } from '@attraccess/react-query-client';

/**
 * Whether the signed-in user may open the license settings (`system.settings.manage`). Reads the cached current user
 * instead of `useAuth`, which itself shows toasts: the license toast must not import it back. Signed out is false.
 * Follows the cache, so a toast still open when the user signs out drops its settings link.
 */
export function useCanManageSettings(): boolean {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
    [queryClient],
  );
  const canManage = () =>
    queryClient
      .getQueryData<GetCurrentResponse | null>(UseGetCurrentKeyFn())
      ?.effectivePermissions?.includes('system.settings.manage') ?? false;
  return useSyncExternalStore(subscribe, canManage, canManage);
}
