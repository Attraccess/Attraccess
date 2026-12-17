import type { DeviceTab } from '@attraccess/plugins-frontend-sdk';
import type { RoutedTabItem } from '@attraccess/plugins-frontend-ui';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { CORE_DEVICE_TABS } from '../shared/devicePaths';
import { useDeviceUis, type DeviceUiEntry } from '../ui/useDeviceUis';
import { useProviderName } from '../shared/useProviderName';
import { toPluginDevice } from './toPluginDevice';
import { useDetailsTranslations } from './useDetailsTranslations';

export interface DeviceTabs {
  owner: DeviceUiEntry | undefined;
  /** The tabs of the plugin that may be shown for this device. */
  pluginTabs: DeviceTab[];
  items: RoutedTabItem[];
}

/** Overview, Settings, Flows and the tabs of the provider's plugin, labelled with the provider. */
export function useDeviceTabs(device: DeviceDetailsDto): DeviceTabs {
  const { t } = useDetailsTranslations();
  const providerName = useProviderName();
  const owner = useDeviceUis().find(({ ui }) => ui.provider === device.provider);
  const plugged = toPluginDevice(device);
  const pluginTabs = (owner?.ui.tabs ?? []).filter((tab) => {
    if ((CORE_DEVICE_TABS as readonly string[]).includes(tab.key)) return false;
    try {
      return tab.isVisible?.(plugged) ?? true;
    } catch {
      return false;
    }
  });
  const isThere = device.missing === null;
  return {
    owner,
    pluginTabs,
    items: [
      { key: 'overview', label: t('tabs.overview'), path: '' },
      { key: 'settings', label: t('tabs.settings'), path: 'settings', hidden: !isThere },
      { key: 'flows', label: t('tabs.flows', { count: device.flows.length }), path: 'flows' },
      ...pluginTabs.map((tab) => ({
        key: tab.key,
        label: t('tabs.plugin', { title: tab.title, provider: providerName(device) }),
        path: tab.key,
        hidden: !isThere,
      })),
    ],
  };
}
