// Shelly management plugin — frontend half.
//
// A module-federation remote. The devices are added, shown, tested and edited on the host's own device pages
// (`/devices`); this plugin plugs its pieces into them through `getDeviceUi()`: the ways to add a Shelly, the
// Settings sections (connection, admin password, MQTT) and the tabs Firmware and Diagnostics of a device. The
// plugin-wide overview of the firmware of all Shellys is a section of the host's Settings.
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { WifiIcon } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import {
  ADMIN_SETTINGS_SLOT,
  hasPluginAuthPermission,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDeviceUi,
  type PluginSlotContribution,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { PluginStore } from 'react-pluggable';
import { AddShellyDevice } from './add/AddShellyDevice';
import { AdminPasswordSection } from './device/AdminPasswordSection';
import { ConnectionSection } from './device/ConnectionSection';
import { DiagnosticsTab } from './device/DiagnosticsTab';
import { FirmwareTab } from './device/FirmwareTab';
import { MqttSection } from './device/MqttSection';
import de from './de.json';
import en from './en.json';
import { ShellyAdminSettings } from './settings/ShellyAdminSettings';
import { ZigbeeSection } from './zigbee/ZigbeeSection';
import { SHELLY_DEVICES_PATH } from './shellyPaths';

// The UI language the app is showing right now, read each time the host asks.
const labels = () => (useTranslationState.getState().language === 'de' ? de : en).plugin;

export default class ShellyPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'shelly-plugin@0.6.0';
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

  /** The old device page lives on the host's device list now. */
  getRoutes(): RouteConfig[] {
    return [{ path: '/shelly', authRequired: true, element: <Navigate replace to={SHELLY_DEVICES_PATH} /> }];
  }

  getDeviceUi(): PluginDeviceUi {
    const text = labels();
    return {
      provider: 'shelly',
      providerName: 'Shelly',
      kinds: [
        {
          provider: 'shelly',
          name: text.kind.name,
          description: text.kind.description,
          icon: <WifiIcon className="sh:h-5 sh:w-5" />,
          keywords: [
            'ip',
            'address',
            'discover',
            'scan',
            'mdns',
            'wifi',
            'lan',
            'ble',
            'bluetooth',
            'factory reset',
            'new',
          ],
          isVisible: (auth) => hasPluginAuthPermission(auth, 'resources.update'),
          render: ({ onAdded, onCancel }) => <AddShellyDevice onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'connection',
          title: text.sections.connection,
          render: ({ deviceId }) => <ConnectionSection deviceId={deviceId} />,
        },
        {
          key: 'admin-password',
          title: text.sections.adminPassword,
          render: ({ deviceId, onSaved }) => <AdminPasswordSection deviceId={deviceId} onSaved={onSaved} />,
        },
        {
          key: 'zigbee',
          title: text.sections.zigbee,
          isVisible: (device) => device.features?.includes('zigbee-radio') === true,
          render: ({ deviceId, onSaved }) => <ZigbeeSection deviceId={deviceId} onSaved={onSaved} />,
        },
        {
          key: 'mqtt',
          title: text.sections.mqtt,
          render: ({ deviceId }) => <MqttSection deviceId={deviceId} />,
        },
      ],
      tabs: [
        {
          key: 'firmware',
          title: text.tabs.firmware,
          render: ({ deviceId }) => <FirmwareTab deviceId={deviceId} />,
        },
        {
          key: 'diagnostics',
          title: text.tabs.diagnostics,
          render: ({ deviceId }) => <DiagnosticsTab deviceId={deviceId} />,
        },
      ],
    };
  }

  getSlotContributions(): PluginSlotContribution[] {
    return [
      {
        slotId: ADMIN_SETTINGS_SLOT,
        key: 'shelly-admin',
        title: 'Shelly',
        render: () => <ShellyAdminSettings />,
      },
    ];
  }
}
