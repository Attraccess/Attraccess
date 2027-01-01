import { useCallback } from 'react';
import { useGetPluginSystemStatus } from '@attraccess/react-query-client';
import { reloadPage } from '../../../../utils/reloadPage';
import { getServerInstanceId, waitForServerRestart } from '../../../../utils/serverRestart';

/**
 * Switching a module that a plugin needs loads or unloads the plugin, which restarts the server (`restartsServer` of
 * the module list). The page then reloads once the new server answers, so the plugin's pages and menu entries follow.
 *
 * Call the result before the change is saved, and what it returns after it. `onTimeout` runs when the server stays away.
 * It returns null when the page cannot reload itself: nothing restarts, or the running server cannot be told from the
 * new one.
 */
export function usePluginModuleRestart(restartsServer: boolean) {
  const { refetch } = useGetPluginSystemStatus(undefined, undefined, { enabled: false });

  return useCallback(async () => {
    if (!restartsServer) return null;
    const getStatus = async () => (await refetch()).data;
    const previous = await getServerInstanceId(getStatus).catch(() => undefined);
    if (!previous) return null;
    return (onTimeout: () => void) => {
      void waitForServerRestart(previous, getStatus).then(reloadPage, onTimeout);
    };
  }, [restartsServer, refetch]);
}
