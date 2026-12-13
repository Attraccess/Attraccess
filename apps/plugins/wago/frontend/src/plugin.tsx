import './styles.css';
import type {
  AttraccessFrontendPlugin,
  AttraccessFrontendPluginAuthData,
  PluginSidebarItem,
  RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { ControllersPage } from './controllers/ControllersPage';
import { ConfigurationPage } from './configuration/ConfigurationPage';
import { HistoryPage } from './front-panel/HistoryPage';
import { WagoLogoIcon } from './shared/WagoLogoIcon';

export default class WagoPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'wago-plugin@0.2.2';
  }

  getDependencies(): string[] {
    return [];
  }

  init(store: PluginStore): void {
    this.pluginStore = store;
  }

  activate(): void {
    /* no setup required */
  }

  deactivate(): void {
    /* no teardown required */
  }

  onApiAuthStateChange(authData: null | AttraccessFrontendPluginAuthData): void {
    void authData;
  }

  onApiEndpointChange(endpoint: string): void {
    void endpoint;
  }

  getRoutes(): RouteConfig[] {
    return [
      { path: '/wago', authRequired: 'resources.update', element: <ControllersPage /> },
      {
        path: '/wago/controllers/:controllerId/configuration',
        authRequired: 'resources.update',
        element: <ConfigurationPage />,
      },
      {
        path: '/wago/controllers/:controllerId/configuration/history',
        authRequired: 'resources.update',
        element: <HistoryPage />,
      },
    ];
  }

  getSidebarItems(): PluginSidebarItem[] {
    return [{ label: 'WAGO', path: '/wago', group: 'devices', icon: <WagoLogoIcon /> }];
  }
}
