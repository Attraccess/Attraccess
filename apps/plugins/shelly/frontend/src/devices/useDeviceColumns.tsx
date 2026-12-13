// Columns of the Shelly devices table: device, address, model, auth state, firmware and the row actions
// FEATURE: Shelly devices are sorted and searched like every other table
import type { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { reprobeDevice, type FirmwareOverviewEntry, type ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';
import { useAddressLabel } from './useAddressLabel';
import { AuthChip } from './AuthChip';
import { FirmwareCell } from './firmware/FirmwareCell';
import { UpdateAvailableIndicator } from './firmware/UpdateAvailableIndicator';
import { IdentityUnknownIndicator } from './IdentityUnknownIndicator';
import { ProbeErrorIndicator } from './ProbeErrorIndicator';
import { RowActions } from './RowActions';

export interface DeviceColumnsOptions {
  firmware: Record<number, FirmwareOverviewEntry>;
  rowBusyId: number | null;
  setInfoDevice: (device: ShellyDevice) => void;
  setFirmwareDevice: (device: ShellyDevice) => void;
  setMqttDevice: (device: ShellyDevice) => void;
  setAuthDevice: (device: ShellyDevice) => void;
  setStorePasswordDevice: (device: ShellyDevice) => void;
  onDelete: (device: ShellyDevice) => Promise<void>;
  withRowBusy: (id: number, action: () => Promise<unknown>) => Promise<void>;
}

const ADDRESS_CLASS = 'sh:hidden sh:sm:table-cell sh:md:hidden sh:lg:table-cell';

export function useDeviceColumns({
  firmware,
  rowBusyId,
  setInfoDevice,
  setFirmwareDevice,
  setMqttDevice,
  setAuthDevice,
  setStorePasswordDevice,
  onDelete,
  withRowBusy,
}: DeviceColumnsOptions): DataTableColumn<ShellyDevice>[] {
  const { t } = useShellyTranslations();
  const addressLabel = useAddressLabel();
  const generationLabel = (device: ShellyDevice) =>
    device.generation === null
      ? t('devices.unknown')
      : t(device.generation === 1 ? 'devices.generation' : 'devices.generationPlus', {
          generation: device.generation,
        });

  return [
    {
      id: 'name',
      header: t('devices.device'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (device) => device.name,
      cellClassName: 'sh:whitespace-nowrap',
      cell: (device) => (
        <>
          <div className="sh:flex sh:items-center sh:gap-1">
            <span
              className="sh:max-w-36 sh:truncate sh:font-medium sh:text-default-800 sh:sm:max-w-48"
              title={device.name}
            >
              {device.name}
            </span>
            {device.hardwareId === null && <IdentityUnknownIndicator />}
            {device.lastProbeError && <ProbeErrorIndicator message={device.lastProbeError} />}
            <UpdateAvailableIndicator entry={firmware[device.id]} />
          </div>
          <div className="sh:text-xs sh:text-default-500 sh:sm:hidden sh:md:block sh:lg:hidden">
            {addressLabel(device)}
          </div>
        </>
      ),
    },
    {
      id: 'address',
      header: t('devices.address'),
      className: ADDRESS_CLASS,
      sortable: true,
      searchable: true,
      sortValue: (device) => addressLabel(device),
      cellClassName: 'sh:whitespace-nowrap sh:text-default-600',
      cell: (device) => addressLabel(device),
    },
    {
      id: 'model',
      header: t('devices.model'),
      className: 'sh:hidden sh:lg:table-cell',
      sortable: true,
      searchable: true,
      sortValue: (device) => device.model,
      cellClassName: 'sh:whitespace-nowrap',
      cell: (device) => (
        <div className="sh:flex sh:items-center sh:gap-1.5">
          <span className="sh:max-w-36 sh:truncate" title={device.model ?? undefined}>
            {device.model ?? '—'}
          </span>
          <Chip variant="soft" size="sm" className="sh:whitespace-nowrap">
            {generationLabel(device)}
          </Chip>
        </div>
      ),
    },
    {
      id: 'auth',
      header: t('devices.auth'),
      className: 'sh:hidden sh:sm:table-cell',
      sortable: true,
      // Groups by auth state, then by whether a password is stored.
      sortValue: (device) => `${device.authState}:${device.adminPasswordState ?? ''}`,
      cellClassName: 'sh:whitespace-nowrap',
      cell: (device) => <AuthChip device={device} />,
    },
    {
      id: 'firmware',
      header: t('devices.firmware'),
      className: 'sh:hidden sh:xl:table-cell',
      cellClassName: 'sh:whitespace-nowrap',
      cell: (device) => <FirmwareCell entry={firmware[device.id]} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cellClassName: 'sh:whitespace-nowrap',
      cell: (device) => (
        <RowActions
          device={device}
          isBusy={rowBusyId === device.id}
          onInfo={() => setInfoDevice(device)}
          onFirmware={() => setFirmwareDevice(device)}
          onMqtt={() => setMqttDevice(device)}
          onAuth={() => setAuthDevice(device)}
          onStorePassword={() => setStorePasswordDevice(device)}
          onReprobe={() => withRowBusy(device.id, () => reprobeDevice(device.id))}
          onDelete={() => onDelete(device)}
        />
      ),
    },
  ];
}
