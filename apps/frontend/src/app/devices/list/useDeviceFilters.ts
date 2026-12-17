import type { DeviceListItemDto } from '@attraccess/react-query-client';
import type { DataTableFilter } from '@attraccess/plugins-frontend-ui';
import { useProviderName } from '../shared/useProviderName';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { DEVICE_HEALTH_KEYS, deviceHealthKey } from './deviceHealthKey';
import { useListTranslations } from './useListTranslations';

const ALL = 'all';

export function useDeviceFilters(devices: readonly DeviceListItemDto[]): DataTableFilter<DeviceListItemDto>[] {
  const { t } = useListTranslations();
  const { t: tShared } = useSharedTranslations();
  const all = { value: ALL, label: t('filters.all') };
  const providerName = useProviderName();
  const providers = new Map(devices.map((device) => [device.provider, providerName(device)]));
  return [
    {
      id: 'provider',
      label: t('filters.provider'),
      defaultValue: ALL,
      options: [all, ...Array.from(providers, ([value, label]) => ({ value, label }))],
      matches: ({ provider }, value) => provider === value,
      'data-cy': 'device-filter-provider',
    },
    {
      id: 'health',
      label: t('filters.health'),
      defaultValue: ALL,
      options: [all, ...DEVICE_HEALTH_KEYS.map((value) => ({ value, label: tShared(`health.${value}`) }))],
      matches: (device, value) => deviceHealthKey(device) === value,
      'data-cy': 'device-filter-health',
    },
  ];
}
