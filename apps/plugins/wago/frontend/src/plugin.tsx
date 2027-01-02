import './styles.css';
import {
  ADMIN_SETTINGS_SLOT,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDeviceUi,
  type PluginSlotContribution,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { Navigate } from 'react-router-dom';
import { ControllerRemovedPage } from './controllers/ControllerRemovedPage';
import { deviceUiText, getWagoDeviceUi } from './devices/getWagoDeviceUi';
import { MqttSettingsForm } from './devices/MqttSettingsForm';
import { RedirectToController } from './devices/RedirectToController';

export default class WagoPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'wago-plugin@0.4.0';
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
      { path: '/wago', authRequired: true, element: <Navigate replace to="/devices?provider=wago" /> },
      { path: '/wago/removed', authRequired: true, element: <ControllerRemovedPage /> },
      {
        path: '/wago/controllers/:controllerId/configuration',
        authRequired: true,
        element: <RedirectToController tab="configuration" />,
      },
      {
        path: '/wago/controllers/:controllerId/configuration/history',
        authRequired: true,
        element: <RedirectToController tab="history" />,
      },
    ];
  }

  getDeviceUi(): PluginDeviceUi {
    return getWagoDeviceUi();
  }

  getSlotContributions(): PluginSlotContribution[] {
    return [
      {
        slotId: ADMIN_SETTINGS_SLOT,
        key: 'wago-settings',
        title: deviceUiText().settingsTitle,
        render: () => <MqttSettingsForm />,
      },
    ];
  }
}
