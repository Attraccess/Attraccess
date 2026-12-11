// Matter plugin — frontend half.
//
// A module-federation remote that registers the Matter page, one sidebar entry in the host's "Devices" group and the
// resource page's Matter tile (ATT-1556).
import './styles.css';
import { CableIcon } from 'lucide-react';
import {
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
import { MATTER_PAGE_PERMISSIONS } from '../../backend/permission-keys';
import { MatterPage } from './MatterPage';
import { MATTER_ROUTE_PATHS } from './matterPaths';
import { setMatterAuthData } from './permissions';
import de from './de.json';
import en from './en.json';
import { ResourceDevices } from './resource/ResourceDevices';
import { useResourceDevicesSection } from './resource/useResourceDevicesSection';

export default class MatterPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getSlotContributions(): PluginSlotContribution[] {
    const labels = useTranslationState.getState().language === 'de' ? de : en;
    // The host shows a `manage` section to resource managers only; the hook also asks for `resources.update`
    // together with `matter.devices.read`, like the API.
    const contribution: ResourceOverviewContribution = {
      slotId: RESOURCE_OVERVIEW_SLOT,
      key: 'matter-resource-devices',
      zone: 'manage',
      audience: 'managers',
      title: labels.resource.title,
      icon: <CableIcon size={16} />,
      useSection: ({ resourceId }) => useResourceDevicesSection(resourceId),
      render: ({ resourceId }) => <ResourceDevices resourceId={resourceId} />,
    };
    return [contribution];
  }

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
    // Any Matter or Thread read key opens the page; each tab then checks its own permission inside MatterPage. The host
    // router takes flat routes, so every subpage is one route that renders the same layout (`/matter` redirects to the
    // first tab the user may see). The sidebar entry stays highlighted on all of them (`dashboardPaths: ["/matter"]`).
    return MATTER_ROUTE_PATHS.map((path) => ({
      path,
      authRequired: [...MATTER_PAGE_PERMISSIONS],
      element: <MatterPage />,
    }));
  }

  getSidebarItems(): PluginSidebarItem[] {
    return [{ label: 'Matter', path: '/matter', group: 'devices', icon: <CableIcon className="mt:w-5 mt:h-5" /> }];
  }
}
