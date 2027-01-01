import { useCallback } from 'react';
import { useGetPlugins, useGetPluginSystemStatus } from '@attraccess/react-query-client';
import { reloadPage } from '../../../../utils/reloadPage';
import { getServerInstanceId, waitForServerRestart } from '../../../../utils/serverRestart';

/**
 * A module that a plugin declares in its license makes the server restart when switched: the plugin is loaded or
 * unloaded. The page then reloads once the new server answers, so the plugin's pages and menu entries follow.
 */
export function usePluginModuleRestart(module: string) {
  const { data: plugins } = useGetPlugins();
  const { refetch } = useGetPluginSystemStatus(undefined, undefined, { enabled: false });
  const restartsServer = !!plugins?.some((plugin) => plugin.license?.modules?.includes(module));

  /** Call before the change is saved; run the result after it. `onTimeout` runs when the server stays away. */
  const reloadAfterRestart = useCallback(async () => {
    if (!restartsServer) return () => undefined;
    const getStatus = async () => (await refetch()).data;
    const previous = await getServerInstanceId(getStatus).catch(() => undefined);
    return (onTimeout: () => void) => {
      if (!previous) return;
      void waitForServerRestart(previous, getStatus).then(reloadPage, onTimeout);
    };
  }, [restartsServer, refetch]);

  return { restartsServer, reloadAfterRestart };
}
