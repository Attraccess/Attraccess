import { useMemo } from 'react';
import { matchPath } from 'react-router-dom';
import usePluginState from './plugin.state';

/** Whether the current page is a plugin page without the app shell (for example a public display screen). */
export function useIsBarePluginPage(pathname: string): boolean {
  const plugins = usePluginState((state) => state.plugins);
  return useMemo(
    () =>
      plugins.some((manifest) => {
        try {
          return (manifest.plugin.getRoutes?.() ?? []).some(
            (route) => route.noLayout && route.path && matchPath(route.path, pathname),
          );
        } catch {
          return false;
        }
      }),
    [plugins, pathname],
  );
}
