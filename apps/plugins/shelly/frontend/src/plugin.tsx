// Shelly management plugin — frontend half.
//
// A module-federation remote that registers the device-registry page, a
// sidebar entry and the resource page's Shelly tile (ATT-1556). Access is gated
// behind `resources.update`.
import './styles.css';
import { WifiIcon } from 'lucide-react';
import {
  hasPluginAuthPermission,
  RESOURCE_OVERVIEW_SLOT,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginSidebarItem,
  type PluginSlotContribution,
  type ResourceOverviewContribution,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { PluginStore } from 'react-pluggable';
import { DevicesPage } from './devices/DevicesPage';
import de from './de.json';
import en from './en.json';
import { ResourceDevices } from './resource/ResourceDevices';
import type { ResourceAccess } from './resource/resourceAccess';
import { useResourceDevicesSection } from './resource/useResourceDevicesSection';

export default class ShellyPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;
  private resourceAllowed = false;
  private readonly authListeners = new Set<() => void>();
  private readonly resourceAccess: ResourceAccess = {
    getSnapshot: () => this.resourceAllowed,
    subscribe: (listener) => {
      this.authListeners.add(listener);
      return () => {
        this.authListeners.delete(listener);
      };
    },
  };

  getSlotContributions(): PluginSlotContribution[] {
    const labels = useTranslationState.getState().language === 'de' ? de : en;
    const contribution: ResourceOverviewContribution = {
      slotId: RESOURCE_OVERVIEW_SLOT,
      key: 'shelly-resource-devices',
      zone: 'manage',
      audience: 'managers',
      title: labels.resource.title,
      icon: <WifiIcon size={16} />,
      useSection: ({ resourceId }) => useResourceDevicesSection(resourceId, this.resourceAccess),
      render: ({ resourceId }) => <ResourceDevices resourceId={resourceId} access={this.resourceAccess} />,
    };
    return [contribution];
  }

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

  onApiAuthStateChange(authData: null | AttraccessFrontendPluginAuthData): void {
    this.resourceAllowed = hasPluginAuthPermission(authData, 'resources.update');
    this.authListeners.forEach((listener) => listener());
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
