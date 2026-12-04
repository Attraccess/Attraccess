import { DataTable, type DataTableRowProps } from '@attraccess/plugins-frontend-ui';
import type { ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';
import { EmptyDevices } from './EmptyDevices';
import { useDeviceColumns, type DeviceColumnsOptions } from './useDeviceColumns';

interface DevicesTableProps extends DeviceColumnsOptions {
  devices: ShellyDevice[];
  onAdd: () => void;
}

export function DevicesTable({ devices, onAdd, ...rowProps }: DevicesTableProps) {
  const { t, language } = useShellyTranslations();
  const columns = useDeviceColumns(rowProps);
  const { firmware, rowBusyId } = rowProps;
  // The API lists devices in the order they were added; no column shows that, so no column is marked sorted.
  return (
    <DataTable<ShellyDevice>
      aria-label={t('devices.table')}
      data-cy="shelly-device-table"
      columns={columns}
      rows={devices}
      rowProps={(device): DataTableRowProps => ({ 'data-cy': `shelly-device-row-${device.id}` })}
      urlPrefix="devices"
      search
      emptyContent={<EmptyDevices onAdd={onAdd} />}
      // Required: without it react-aria caches the rendered rows, and the row closures keep the
      // firmware/busy state they were first rendered with.
      dependencies={[firmware, rowBusyId, language]}
    />
  );
}
