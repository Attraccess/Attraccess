import type { DeviceListItemDto } from '@attraccess/react-query-client';
import type { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { deviceName } from '../shared/deviceName';
import { devicePath } from '../shared/devicePaths';
import { DeviceTypeIcon } from '../shared/DeviceTypeIcon';
import { useProviderName } from '../shared/useProviderName';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { deviceHealthKey } from './deviceHealthKey';
import { DeviceFlowsCell } from './DeviceFlowsCell';
import { DeviceRowActions } from './DeviceRowActions';
import { DeviceValuesCell } from './DeviceValuesCell';
import { useListTranslations } from './useListTranslations';

export function useDeviceColumns(): DataTableColumn<DeviceListItemDto>[] {
  const { t } = useListTranslations();
  const { t: tShared } = useSharedTranslations();
  const providerName = useProviderName();
  return [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (device) => deviceName(device, tShared),
      searchValue: (device) => [deviceName(device, tShared), device.model, tShared(`types.${device.type}`)],
      cell: (device) => (
        <div className="flex items-center gap-2">
          <DeviceTypeIcon type={device.type} />
          <div className="min-w-32">
            <Link
              to={devicePath(device)}
              className="font-medium hover:underline wrap-anywhere"
              onClick={(event) => event.stopPropagation()}
            >
              {deviceName(device, tShared)}
            </Link>
            {device.model && <span className="block text-xs text-muted wrap-anywhere">{device.model}</span>}
          </div>
        </div>
      ),
    },
    {
      id: 'provider',
      header: t('columns.provider'),
      sortable: true,
      searchable: true,
      sortValue: providerName,
      cell: providerName,
    },
    {
      id: 'health',
      header: t('columns.health'),
      sortable: true,
      sortValue: (device) => tShared(`health.${deviceHealthKey(device)}`),
      cell: ({ health, missing }) => <DeviceHealthChip health={health} missing={missing} />,
    },
    {
      id: 'values',
      header: t('columns.values'),
      cell: ({ values }) => <DeviceValuesCell values={values} />,
    },
    {
      id: 'flows',
      header: t('columns.flows'),
      sortable: true,
      searchable: true,
      sortValue: ({ flows }) => flows.length,
      searchValue: ({ flows }) => flows.flatMap(({ name, resourceName }) => [name, resourceName]),
      cell: ({ flows }) => <DeviceFlowsCell flows={flows} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (device) => <DeviceRowActions device={device} />,
    },
  ];
}
