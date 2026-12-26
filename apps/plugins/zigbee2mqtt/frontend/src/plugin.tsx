// Zigbee2MQTT plugin — frontend half.
//
// A module-federation remote. The devices are added, shown and tried on the host's device pages; this plugin plugs
// into them through `getDeviceUi()`: the way to add a Zigbee device, the Zigbee section of a device's settings and its
// Firmware tab. The connections and the plugin's settings are a section of the host's Settings.
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import {
  ADMIN_SETTINGS_SLOT,
  hasPluginAuthPermission,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDeviceUi,
  type PluginSlotContribution,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import { RadioTowerIcon } from 'lucide-react';
import type { PluginStore } from 'react-pluggable';
import { AddZigbeeDevice } from './add/AddZigbeeDevice';
import de from './de.json';
import { FirmwareTab } from './device/FirmwareTab';
import { ZigbeeSection } from './device/ZigbeeSection';
import en from './en.json';
import { ZigbeeSettings } from './settings/ZigbeeSettings';

// The UI language the app is showing right now, read each time the host asks.
const labels = () => (useTranslationState.getState().language === 'de' ? de : en).plugin;

export default class Zigbee2MqttPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'zigbee2mqtt-plugin@0.1.0';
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
    return [];
  }

  getDeviceUi(): PluginDeviceUi {
    const text = labels();
    return {
      provider: 'zigbee2mqtt',
      providerName: 'Zigbee2MQTT',
      deleteNotice: text.deleteNotice,
      kinds: [
        {
          provider: 'zigbee2mqtt',
          name: text.kind.name,
          description: text.kind.description,
          icon: <RadioTowerIcon className="zz:h-5 zz:w-5" />,
          keywords: ['zigbee', 'zigbee2mqtt', 'z2m', 'pair', 'mqtt', 'sensor', 'plug', 'button'],
          isVisible: (auth) => hasPluginAuthPermission(auth, 'resources.update'),
          render: ({ onAdded, onCancel }) => <AddZigbeeDevice onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'zigbee',
          title: text.sections.zigbee,
          // Groups are managed in Zigbee2MQTT.
          isVisible: (device) => !device.features?.includes('group'),
          render: ({ deviceId }) => <ZigbeeSection deviceId={deviceId} />,
        },
      ],
      tabs: [
        {
          key: 'firmware',
          title: text.tabs.firmware,
          isVisible: (device) => device.features?.includes('firmware') === true,
          render: ({ deviceId }) => <FirmwareTab deviceId={deviceId} />,
        },
      ],
    };
  }

  getSlotContributions(): PluginSlotContribution[] {
    return [
      {
        slotId: ADMIN_SETTINGS_SLOT,
        key: 'zigbee2mqtt-admin',
        title: 'Zigbee2MQTT',
        render: () => <ZigbeeSettings />,
      },
    ];
  }
}
