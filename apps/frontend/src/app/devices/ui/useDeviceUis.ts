import type { AttraccessFrontendPluginAuthData, PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import usePluginState from '../../plugins/plugin.state';
import { toPluginAuthUser } from '../../plugins/toPluginAuthUser';
import { useHttpDeviceUi } from './useHttpDeviceUi';
import { useMqttDeviceUi } from './useMqttDeviceUi';

export interface DeviceUiEntry {
  ui: PluginDeviceUi;
  /** The plugin's own name, for logs; null for Attraccess itself. */
  pluginName: string | null;
  /** The manifest name, which identifies the plugin for live updates; null for Attraccess itself. */
  manifestName: string | null;
}

/** The device pages of Attraccess itself (HTTP and MQTT devices), and every plugin's `getDeviceUi()`. */
export function useDeviceUis(): DeviceUiEntry[] {
  const plugins = usePluginState((state) => state.plugins);
  const language = useTranslationState((state) => state.language);
  const http = useHttpDeviceUi();
  const mqtt = useMqttDeviceUi();
  const { user } = useAuth();
  // A plugin decides by the signed-in user, who reaches it in an effect after the first render.
  const [revision, setRevision] = useState(0);
  const userId = user?.id;
  useEffect(() => setRevision((current) => current + 1), [plugins, userId]);

  return useMemo(() => {
    const entries: DeviceUiEntry[] = [http, mqtt].map((ui) => ({ ui, pluginName: null, manifestName: null }));
    const seen = new Set(entries.map(({ ui }) => ui.provider));
    for (const manifest of plugins) {
      const pluginName = manifest.plugin.getPluginName();
      try {
        const ui = manifest.plugin.getDeviceUi?.();
        if (!ui || seen.has(ui.provider)) continue;
        seen.add(ui.provider);
        entries.push({ ui, pluginName, manifestName: manifest.name });
      } catch (error) {
        console.error(`Attraccess Plugin System: getDeviceUi() of plugin "${pluginName}" threw`, error);
      }
    }
    return entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `revision` and `language` ask the plugins again.
  }, [plugins, http, mqtt, revision, language]);
}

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
