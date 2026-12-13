import { useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { COMPANION_SETTINGS_PATH } from './devicePaths';

/** The page a device is set up on, unless this user may not open it. Only administrators manage Companion PCs. */
export function useOpenableLink() {
  const { hasPermission } = useAuth();
  const mayManageSettings = hasPermission('system.settings.manage');
  return useCallback(
    (link: string | null): string | null => (link === COMPANION_SETTINGS_PATH && !mayManageSettings ? null : link),
    [mayManageSettings],
  );
}
