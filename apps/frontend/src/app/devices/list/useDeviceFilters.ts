import type { DeviceListItemDto } from '@attraccess/react-query-client';
import type { DataTableFilter } from '@attraccess/plugins-frontend-ui';
import { useProviderName } from '../shared/useProviderName';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useDeviceUis } from '../ui/useDeviceUis';
import { DEVICE_HEALTH_KEYS, deviceHealthKey } from './deviceHealthKey';
import { useListTranslations } from './useListTranslations';

const ALL = 'all';
/** Attraccess's own kinds first, then the plugins it ships with; others follow by name. */
const ORDER = ['http', 'mqtt', 'companion', 'matter', 'shelly', 'printers', 'wago', 'cesentry'];

const rank = (provider: string) => {
  const index = ORDER.indexOf(provider);
  return index === -1 ? ORDER.length : index;
};

/**
 * The provider filter offers every installed kind of device, whether one is added yet or not, so a link such as
 * `/devices?provider=shelly` works from the start. A device whose plugin is gone keeps its provider on offer too.
 */
export function useDeviceFilters(devices: readonly DeviceListItemDto[]): DataTableFilter<DeviceListItemDto>[] {
  const { t } = useListTranslations();
  const { t: tShared } = useSharedTranslations();
  const all = { value: ALL, label: t('filters.all') };
  const providerName = useProviderName();
  const uis = useDeviceUis();
  const providers = new Map(devices.map((device) => [device.provider, providerName(device)]));
  for (const { ui } of uis) {
    const { provider } = ui;
    if (!providers.has(provider)) {
      providers.set(provider, providerName({ provider, providerName: ui.providerName ?? provider }));
    }
  }
  const options = Array.from(providers, ([value, label]) => ({ value, label })).sort(
    (a, b) => rank(a.value) - rank(b.value) || a.label.localeCompare(b.label),
  );
  return [
    {
      id: 'provider',
      label: t('filters.provider'),
      defaultValue: ALL,
      options: [all, ...options],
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
