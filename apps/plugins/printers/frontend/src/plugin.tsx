// 3D Printers plugin, frontend half: a module-federation remote.
//
// Printers are added, shown and removed on the host's device pages (`/devices`); this plugin plugs in the add page,
// the Settings sections and the tabs Files and Prints. Machines with a printer get a card on their page, progress in
// the list, and their own settings; the dashboard gets a widget.
import './styles.css';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import {
  ADMIN_SETTINGS_SLOT,
  hasPluginAuthPermission,
  RESOURCE_ACTIVE_SESSION_SLOT,
  RESOURCE_LIST_ROW_SLOT,
  RESOURCE_OVERVIEW_SLOT,
  RESOURCE_SETTINGS_SLOT,
  type AttraccessFrontendPlugin,
  type AttraccessFrontendPluginAuthData,
  type PluginDashboardWidget,
  type PluginDeviceUi,
  type PluginSidebarItem,
  type PluginSlotContribution,
  type ResourceActiveSessionSlotContext,
  type ResourceOverviewContribution,
  type ResourceSettingsContribution,
  type ResourceSlotContext,
  type RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import { BoxIcon, PrinterIcon } from 'lucide-react';
import type { PluginStore } from 'react-pluggable';
import { AddPrinter } from './add/AddPrinter';
import de from './de.json';
import { ConnectionSection } from './device/ConnectionSection';
import { FileList } from './device/FileList';
import { PrinterSettingsSection } from './device/PrinterSettingsSection';
import { PrintHistory } from './device/PrintHistory';
import en from './en.json';
import { ListRowStatus } from './machine/ListRowStatus';
import { PrinterPanel } from './machine/PrinterPanel';
import { SessionPrinterCard } from './machine/SessionPrinterCard';
import { usePrinterSection } from './machine/usePrinterSection';
import { MachineSettings } from './settings/MachineSettings';
import { PrinterPluginSettings } from './settings/PrinterPluginSettings';
import { SlicerPage } from './slicer/SlicerPage';
import { isSlicerOffered, refreshSlicerOffered, subscribeSlicerOffered } from './slicer/sidebarState';
import { PrintersWidget } from './widget/PrintersWidget';

const MANAGE = 'printers.manage';

// The UI language the app is showing right now, read each time the host asks.
const labels = () => (useTranslationState.getState().language === 'de' ? de : en).plugin;

export default class PrintersPlugin implements AttraccessFrontendPlugin {
  pluginStore!: PluginStore;

  getPluginName(): string {
    return 'printers-plugin@0.1.0';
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
    // Signed out, the host still tells the endpoint and the rights, without a user.
    void refreshSlicerOffered(!!authData?.user);
  }

  onApiEndpointChange(_endpoint: string): void {
    // no-op
  }

  getRoutes(): RouteConfig[] {
    return [
      { path: '/printer-slicer', authRequired: true, element: <SlicerPage /> },
      // The editor fills the page and lets only its own parts scroll.
      { path: '/printer-slicer/:fileId', authRequired: true, fullHeight: true, element: <SlicerPage /> },
    ];
  }

  getSidebarItems(): PluginSidebarItem[] {
    if (!isSlicerOffered()) return [];
    return [{ label: labels().sidebar, path: '/printer-slicer', icon: <BoxIcon className="pr:size-4" /> }];
  }

  onSidebarItemsChange(listener: () => void): () => void {
    return subscribeSlicerOffered(listener);
  }

  getDeviceUi(): PluginDeviceUi {
    const text = labels();
    return {
      provider: 'printers',
      providerName: text.name,
      kinds: [
        {
          provider: 'printers',
          name: text.kind.name,
          description: text.kind.description,
          icon: <PrinterIcon className="pr:size-5" />,
          keywords: ['3d', 'printer', 'drucker', 'bambu', 'prusa', 'octoprint', 'klipper', 'moonraker'],
          isVisible: (auth) => hasPluginAuthPermission(auth, MANAGE),
          render: ({ onAdded, onCancel }) => <AddPrinter onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'connection',
          title: text.sections.connection,
          render: ({ deviceId, onSaved }) => <ConnectionSection deviceId={deviceId} onSaved={onSaved} />,
        },
        {
          key: 'printer',
          title: text.sections.printer,
          render: ({ deviceId }) => <PrinterSettingsSection deviceId={deviceId} />,
        },
      ],
      tabs: [
        { key: 'files', title: text.tabs.files, render: ({ deviceId }) => <FileList deviceId={deviceId} /> },
        { key: 'prints', title: text.tabs.prints, render: ({ deviceId }) => <PrintHistory deviceId={deviceId} /> },
      ],
    };
  }

  getDashboardWidgets(): PluginDashboardWidget[] {
    const text = labels().widget;
    return [
      {
        id: 'printers-overview',
        title: text.title,
        description: text.description,
        icon: <PrinterIcon className="pr:size-5" />,
        keywords: ['3d', 'printer', 'drucker'],
        sizes: ['small', 'medium', 'large'],
        defaultSize: 'medium',
        render: (props) => <PrintersWidget {...props} />,
      },
    ];
  }

  getSlotContributions(): PluginSlotContribution[] {
    const text = labels();
    const overview: ResourceOverviewContribution = {
      slotId: RESOURCE_OVERVIEW_SLOT,
      key: 'printers-overview',
      zone: 'controls',
      audience: 'everyone',
      title: text.kind.name,
      icon: <PrinterIcon className="pr:size-4" />,
      useSection: ({ resourceId }) => usePrinterSection(resourceId),
      render: ({ resourceId }) => <PrinterPanel resourceId={resourceId} />,
    };
    const session: PluginSlotContribution<ResourceActiveSessionSlotContext> = {
      slotId: RESOURCE_ACTIVE_SESSION_SLOT,
      key: 'printers-session',
      render: ({ resourceId }) => <SessionPrinterCard resourceId={resourceId} />,
    };
    const row: PluginSlotContribution<ResourceSlotContext> = {
      slotId: RESOURCE_LIST_ROW_SLOT,
      key: 'printers-row',
      render: ({ resourceId }) => <ListRowStatus resourceId={resourceId} />,
    };
    const settings: ResourceSettingsContribution = {
      slotId: RESOURCE_SETTINGS_SLOT,
      key: 'printers-settings',
      title: text.kind.name,
      render: ({ resourceId }) => <MachineSettings resourceId={resourceId} />,
    };
    const admin: PluginSlotContribution = {
      slotId: ADMIN_SETTINGS_SLOT,
      key: 'printers-admin',
      title: text.name,
      render: () => <PrinterPluginSettings />,
    };
    return [overview, session as PluginSlotContribution, row as PluginSlotContribution, settings, admin];
  }
}
