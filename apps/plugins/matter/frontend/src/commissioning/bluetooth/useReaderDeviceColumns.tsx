import { TableRowActions, type DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { CheckIcon } from 'lucide-react';
import { useMatterTranslations } from '../../i18n';
import type { ReaderScanDevice } from './bluetoothApi';

/** Signal strength in words: from -65 dBm strong, from -80 dBm medium, below weak. */
export const signalOf = (rssi: number | undefined): 'strong' | 'medium' | 'weak' | 'unknown' => {
  if (rssi === undefined) return 'unknown';
  if (rssi >= -65) return 'strong';
  return rssi >= -80 ? 'medium' : 'weak';
};

/**
 * Columns of the reader scan: the device (marked when it fits the code and when chosen) and its signal in words, plus
 * the row menu. Technical identifiers stay out of the list; the docs explain how a device is matched to the code.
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
        <span className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
          {device.name ?? device.address}
          {matches(device) && (
            <Chip color="success" variant="soft" size="sm" data-cy="matter-reader-device-match">
              {t('commissioning.bluetooth.reader.matchesCode')}
            </Chip>
          )}
          {isChosen(device) && (
            <Chip color="accent" variant="soft" size="sm" data-cy="matter-reader-device-chosen">
              {t('commissioning.bluetooth.reader.chosenChip')}
            </Chip>
          )}
        </span>
      ),
    },
    {
      id: 'rssi',
      header: t('commissioning.bluetooth.reader.columns.signal'),
      sortable: true,
      sortValue: (device) => device.rssi ?? null,
      cell: (device) => t(`commissioning.bluetooth.reader.signal.${signalOf(device.rssi)}`),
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
