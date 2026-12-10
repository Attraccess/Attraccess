import { Button, DataTable, StatusAlert, type DataTableRowProps } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { useState } from 'react';
import { codeOf } from '../../matterApi';
import { useMatterTranslations } from '../../i18n';
import { scanBleReader, type BleReaderView, type ReaderScanDevice } from './bluetoothApi';
import { discriminatorMatches } from './matterServiceData';
import { useReaderDeviceColumns } from './useReaderDeviceColumns';

const SCAN_ERRORS = new Set([
  'reader_busy',
  'reader_offline',
  'reader_firmware',
  'reader_access_denied',
  'ble_unavailable',
]);
/** `carrier_reader_busy` → `reader_busy`; anything else reads as a generic scan failure. */
const scanErrorKey = (code: string) => {
  const key = code.replace(/^carrier_/, '');
  return SCAN_ERRORS.has(key) ? key : 'carrier_error';
};

/**
 * The reader path of the Bluetooth step: a reader open for plugins (unavailable ones disabled), a scan of up to 10 s
 * and the Matter devices it found, the one that fits the setup code marked. Choosing a row picks the device.
 */
export function ReaderDevicePicker({
  readers,
  codeDiscriminator,
  chosen,
  onChoose,
}: Readonly<{
  readers: BleReaderView[];
  codeDiscriminator: { value: number; short: boolean } | null;
  chosen: { readerId: number; device: ReaderScanDevice } | null;
  onChoose: (choice: { readerId: number; device: ReaderScanDevice }) => void;
}>) {
  const { t, language } = useMatterTranslations();
  const [readerId, setReaderId] = useState<number | null>(chosen?.readerId ?? null);
  const [devices, setDevices] = useState<ReaderScanDevice[] | undefined>(undefined);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const matches = (device: ReaderScanDevice) =>
    codeDiscriminator !== null && discriminatorMatches(device.discriminator, codeDiscriminator);
  const columns = useReaderDeviceColumns(
    matches,
    (device) => chosen?.device.address === device.address,
    (device) => readerId !== null && onChoose({ readerId, device }),
  );

  const scan = async (id: number) => {
    setScanning(true);
    setScanError(null);
    try {
      setDevices((await scanBleReader(id)).devices);
    } catch (error) {
      setDevices([]);
      setScanError(codeOf(error) ?? 'carrier_carrier_error');
    } finally {
      setScanning(false);
    }
  };

  if (readers.length === 0) {
    return (
      <StatusAlert status="warning" data-cy="matter-reader-none">
        {t('commissioning.bluetooth.reader.none')}
      </StatusAlert>
    );
  }

  return (
    <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-reader-picker">
      <RadioGroup
        value={readerId === null ? null : String(readerId)}
        onChange={(value) => {
          const id = Number(value);
          setReaderId(id);
          void scan(id);
        }}
        data-cy="matter-reader-choice"
      >
        <Label>{t('commissioning.bluetooth.reader.label')}</Label>
        {readers.map((reader) => (
          <Radio
            key={reader.readerId}
            value={String(reader.readerId)}
            isDisabled={!reader.available}
            data-cy={`matter-reader-${reader.readerId}`}
          >
            <Radio.Content>
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{reader.name}</Label>
            </Radio.Content>
            {!reader.available && <Description>{t('commissioning.bluetooth.reader.unavailable')}</Description>}
          </Radio>
        ))}
      </RadioGroup>
      {readerId !== null && (
        <>
          {scanError && (
            <StatusAlert
              status="danger"
              title={t('commissioning.bluetooth.reader.scanFailed')}
              data-cy="matter-reader-scan-error"
            >
              {t(`commissioning.bluetooth.scanError.${scanErrorKey(scanError)}`)}
            </StatusAlert>
          )}
          <DataTable<ReaderScanDevice>
            aria-label={t('commissioning.bluetooth.reader.table')}
            data-cy="matter-reader-devices"
            columns={columns}
            rows={devices}
            isLoading={scanning}
            loadingLabel={t('commissioning.bluetooth.reader.scanning')}
            getRowId={(device) => device.address}
            rowProps={(device): DataTableRowProps => ({
              'data-cy': `matter-reader-device-${device.address}`,
              ...(chosen?.device.address === device.address ? { 'data-chosen': 'true' } : {}),
            })}
            persistInUrl={false}
            defaultSort={{ column: 'rssi', direction: 'descending' }}
            emptyMessage={
              scanError ? t('commissioning.bluetooth.reader.noResults') : t('commissioning.bluetooth.reader.empty')
            }
            dependencies={[language, chosen?.device.address, scanError]}
            toolbar={
              <Button
                size="sm"
                variant="secondary"
                isPending={scanning}
                onPress={() => void scan(readerId)}
                data-cy="matter-reader-scan"
              >
                {t('commissioning.bluetooth.reader.scanAgain')}
              </Button>
            }
          />
          {chosen && (
            <p className="mt:text-sm" data-cy="matter-reader-chosen">
              {t('commissioning.bluetooth.reader.chosen', { device: chosen.device.name ?? chosen.device.address })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
