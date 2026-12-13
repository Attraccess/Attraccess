// Shelly management plugin — frontend half.
//
// A module-federation remote that registers the device-registry page and a
// sidebar entry, both behind `resources.update`. The devices of a resource are
// on the host's own Devices tile.
import './styles.css';
import { WifiIcon } from 'lucide-react';
import {
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginSidebarItem,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { DevicesPage } from './devices/DevicesPage';

export default class ShellyPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'shelly-plugin@0.5.0';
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

  onApiAuthStateChange(_authData: null | AttraccessFrontendPluginAuthData): void {
    // no-op
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  getRoutes(): RouteConfig[] {
    return [{ path: '/shelly', authRequired: 'resources.update', element: <DevicesPage /> }];
  }

  getSidebarItems(): PluginSidebarItem[] {
    return [
      {
        label: 'Shelly',
        path: '/shelly',
        group: 'devices',
        icon: <WifiIcon className="sh:w-5 sh:h-5" />,
      },
    ];
  }
}
