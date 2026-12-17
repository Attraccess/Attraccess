import { useDevicesGetOne, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { Button, PageHeader, RoutedTabs, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useParams } from 'react-router-dom';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { DEVICES_PATH } from '../shared/devicePaths';
import { refreshInterval } from '../shared/refreshInterval';
import { DeviceHeader } from './DeviceHeader';
import { FlowsTab } from './tabs/FlowsTab';
import { OverviewTab } from './tabs/OverviewTab';
import { PluginTab } from './tabs/PluginTab';
import { SettingsTab } from './tabs/SettingsTab';
import { useDetailsTranslations } from './useDetailsTranslations';
import { useDeviceLive, type SeenEvent } from './useDeviceLive';
import { useDeviceTabs } from './useDeviceTabs';

/** One device: what it reports now, what can be tried on it, how it is set up and which flows use it. */
export function DeviceDetailsPage() {
  const { t } = useDetailsTranslations();
  const { provider = '', deviceId = '', '*': tabPath = '' } = useParams();
  const {
    data: device,
    error,
    refetch,
    isFetching,
  } = useDevicesGetOne({ path: { provider, deviceId } }, undefined, {
    // The fallback: live updates keep the values current while they are connected.
    refetchInterval: refreshInterval,
    retry: (failures, failure) => !isNotFoundError(failure) && failures < 2,
  });
  const isGone = isNotFoundError(error);
  const { events, isLive } = useDeviceLive(provider, deviceId, Boolean(device) && !isGone);

  if (!device || isGone) {
    return (
      <div>
        <PageHeader title={t('fallbackTitle')} backTo={DEVICES_PATH} />
        {error ? (
          <StatusAlert status={isGone ? 'warning' : 'danger'} title={t(isGone ? 'notFound' : 'loadError')}>
            {isGone ? (
              t('notFoundText')
            ) : (
              <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
                {t('retry')}
              </Button>
            )}
          </StatusAlert>
        ) : (
          <Spinner aria-label={t('loading')} />
        )}
      </div>
    );
  }
  return (
    <DeviceDetails device={device} tabPath={tabPath} isLive={isLive} seen={events} hasRefreshError={Boolean(error)} />
  );
}

interface LoadedProps {
  device: DeviceDetailsDto;
  tabPath: string;
  isLive: boolean;
  seen: readonly SeenEvent[];
  hasRefreshError: boolean;
}

function DeviceDetails({ device, tabPath, isLive, seen, hasRefreshError }: Readonly<LoadedProps>) {
  const { t } = useDetailsTranslations();
  const { owner, pluginTabs, items } = useDeviceTabs(device);
  const tab = tabPath.split('/')[0];
  const pluginTab = pluginTabs.find(({ key }) => key === tab);

  return (
    <div data-cy="device-details">
      <DeviceHeader device={device} />
      <div className="flex flex-col gap-6">
        {hasRefreshError && <StatusAlert status="warning" title={t('refreshError')} />}
        <DeviceHealthChip health={device.health} missing={device.missing} hasSince />
        <RoutedTabs
          items={items}
          basePath={`/devices/${encodeURIComponent(device.provider)}/${encodeURIComponent(device.id)}`}
          aria-label={t('tabs.label')}
          data-cy="device-tabs"
        />
        {tab === 'settings' && device.missing === null && <SettingsTab device={device} />}
        {tab === 'flows' && <FlowsTab device={device} />}
        {pluginTab && owner && device.missing === null && <PluginTab owner={owner} tab={pluginTab} device={device} />}
        {!['settings', 'flows'].includes(tab) && !pluginTab && (
          <OverviewTab device={device} seen={seen} isLive={isLive} />
        )}
      </div>
    </div>
  );
}
