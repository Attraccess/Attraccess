import type { AttraccessFrontendPluginAuthData } from '@attraccess/plugins-frontend-sdk';
import { useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { toPluginAuthUser } from '../../plugins/toPluginAuthUser';

/** The signed-in user as a plugin's `isVisible` wants him. */
export function useDeviceUiAuth(): AttraccessFrontendPluginAuthData | null {
  const { user } = useAuth();
  return useMemo(
    () =>
      user
        ? { authToken: '', user: toPluginAuthUser(user), effectivePermissions: user.effectivePermissions ?? [] }
        : null,
    [user],
  );
}
