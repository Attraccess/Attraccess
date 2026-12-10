import { TableRowActions, type DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { CheckIcon } from 'lucide-react';
import { useMatterTranslations } from '../../i18n';
import type { ReaderScanDevice } from './bluetoothApi';

const hex = (value: number, digits: number) => `0x${value.toString(16).toUpperCase().padStart(digits, '0')}`;

/**
 * Columns of the reader scan: device (marked when chosen), discriminator (marked when it fits the code), vendor and
 * product, RSSI.
 */
export function useReaderDeviceColumns(
  matches: (device: ReaderScanDevice) => boolean,
  isChosen: (device: ReaderScanDevice) => boolean,
  onChoose: (device: ReaderScanDevice) => void,
): DataTableColumn<ReaderScanDevice>[] {
  const { t } = useMatterTranslations();
  return [
    {
      id: 'device',
      header: t('commissioning.bluetooth.reader.columns.device'),
      isRowHeader: true,
      sortable: true,
      sortValue: (device) => device.name ?? device.address,
      cell: (device) => (
        <span className="mt:flex mt:items-center mt:gap-2">
          {device.name ?? device.address}
          {isChosen(device) && (
            <Chip color="accent" variant="soft" size="sm" data-cy="matter-reader-device-chosen">
              {t('commissioning.bluetooth.reader.chosenChip')}
            </Chip>
          )}
        </span>
      ),
    },
    {
      id: 'discriminator',
      header: t('commissioning.bluetooth.reader.columns.discriminator'),
      sortable: true,
      sortValue: (device) => device.discriminator,
      cell: (device) => (
        <span className="mt:flex mt:items-center mt:gap-2">
          {hex(device.discriminator, 3)}
          {matches(device) && (
            <Chip color="success" variant="soft" size="sm" data-cy="matter-reader-device-match">
              {t('commissioning.bluetooth.reader.matchesCode')}
            </Chip>
          )}
        </span>
      ),
    },
    {
      id: 'vendor',
      header: t('commissioning.bluetooth.reader.columns.vendor'),
      sortable: true,
      sortValue: (device) => device.vendorId * 0x10000 + device.productId,
      cell: (device) => `${hex(device.vendorId, 4)} / ${hex(device.productId, 4)}`,
    },
    {
      id: 'rssi',
      header: t('commissioning.bluetooth.reader.columns.rssi'),
      sortable: true,
      sortValue: (device) => device.rssi ?? null,
      cell: (device) =>
        device.rssi === undefined ? t('commissioning.bluetooth.reader.unknown') : `${device.rssi} dBm`,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (device) => (
        <TableRowActions
          itemName={device.name ?? device.address}
          actions={[
            {
              key: 'choose',
              label: t('commissioning.bluetooth.reader.choose'),
              icon: CheckIcon,
              onPress: () => onChoose(device),
              'data-cy': `matter-reader-device-choose-${device.address}`,
            },
          ]}
        />
      ),
    },
  ];
}
