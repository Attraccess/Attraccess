import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { RoutedTabs, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { devicePath } from '../shared/devicePaths';
import { useAuth } from '../../../hooks/useAuth';
import { DeviceHeader } from './DeviceHeader';
import { DeviceReplacement } from './DeviceReplacement';
import { FlowsTab } from './tabs/FlowsTab';
import { OverviewTab } from './tabs/OverviewTab';
import { PluginTab } from './tabs/PluginTab';
import { SettingsTab } from './tabs/SettingsTab';
import { useDetailsTranslations } from './useDetailsTranslations';
import type { SeenEvent } from './useDeviceLive';
import { useDeviceTabs } from './useDeviceTabs';
import { usePluginDevice } from './usePluginDevice';

interface DeviceDetailsProps {
  device: DeviceDetailsDto;
  /** What follows the device in the address: the tab, empty for the overview. */
  tabPath: string;
  isLive: boolean;
  seen: readonly SeenEvent[];
  hasRefreshError: boolean;
}

/** The loaded device: its header, its tabs and the open tab. */
export function DeviceDetails({ device, tabPath, isLive, seen, hasRefreshError }: Readonly<DeviceDetailsProps>) {
  const { t } = useDetailsTranslations();
  const { hasPermission } = useAuth();
  // Settings and plugin tabs get only what live values leave alone, so a push of values does not render them again.
  const plugged = usePluginDevice(device);
  const { owner, pluginTabs, items } = useDeviceTabs(device, plugged);
  const tab = tabPath.split('/')[0];
  const isThere = device.missing === null;
  const pluginTab = pluginTabs.find(({ key }) => key === tab);

  const body = () => {
    if (tab === 'settings') return isThere ? <SettingsTab device={plugged} picture={device.picture} /> : null;
    if (tab === 'flows') return <FlowsTab device={device} />;
    if (pluginTab) return owner && isThere ? <PluginTab owner={owner} tab={pluginTab} device={plugged} /> : null;
    return <OverviewTab device={device} seen={seen} isLive={isLive} />;
  };

  return (
    <div data-cy="device-details">
      <DeviceHeader device={device} />
      <div className="flex flex-col gap-6">
        {hasRefreshError && <StatusAlert status="warning" title={t('refreshError')} />}
        <DeviceHealthChip health={device.health} missing={device.missing} hasSince />
        {hasPermission('resources.update') && <DeviceReplacement provider={device.provider} deviceId={device.id} />}
        <RoutedTabs items={items} basePath={devicePath(device)} aria-label={t('tabs.label')} data-cy="device-tabs" />
        {body()}
      </div>
    </div>
  );
}
