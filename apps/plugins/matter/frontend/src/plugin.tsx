// Matter plugin — frontend half.
//
// A module-federation remote. Its devices are shown, tested and edited on the host's device pages (`getDeviceUi`); the
// overviews about Matter as a whole (network, Thread, connection, batteries, health, software) are the plugin's section
// under Settings (`admin.settings` slot). The old `/matter/...` addresses redirect there.
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import {
  ADMIN_SETTINGS_SLOT,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDeviceUi,
  type PluginSlotContribution,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { MatterAdminSettings } from './admin/MatterAdminSettings';
import de from './de.json';
import { matterDeviceUi } from './deviceui/matterDeviceUi';
import en from './en.json';
import { MatterRedirect } from './MatterRedirect';
import { MATTER_REDIRECTS } from './matterPaths';
import { setMatterAuthData } from './permissions';

// The UI language the app is showing right now, read each time the host asks (not the browser guess).
const language = () => useTranslationState.getState().language;

export default class MatterPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'matter-plugin@0.5.4';
  }

  getDependencies(): string[] {
    return [];
  }

  init(store: PluginStore): void {
    this.pluginStore = store;
  }

  activate(): void {
    // Called when the plugin is installed into the store.
  }

  deactivate(): void {
    // Called when the plugin is uninstalled.
  }

  onApiAuthStateChange(authData: null | AttraccessFrontendPluginAuthData): void {
    setMatterAuthData(authData);
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  getRoutes(): RouteConfig[] {
    // Bookmarks, links in mails and audit entries of the old pages keep working. No sidebar item: they only redirect.
    return MATTER_REDIRECTS.map(({ path, to }) => ({
      path,
      authRequired: true,
      element: <MatterRedirect to={to} />,
    }));
  }

  getDeviceUi(): PluginDeviceUi {
    return matterDeviceUi(language());
  }

  getSlotContributions(): PluginSlotContribution[] {
    const text = (language() === 'de' ? de : en).deviceUi;
    return [
      {
        slotId: ADMIN_SETTINGS_SLOT,
        key: 'matter-admin',
        title: text.settingsTitle,
        render: () => <MatterAdminSettings />,
      },
    ];
  }
}
