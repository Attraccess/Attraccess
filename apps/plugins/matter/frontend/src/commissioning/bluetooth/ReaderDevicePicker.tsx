import { Button, DataTable, StatusAlert, type DataTableRowProps } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { useRef, useState } from 'react';
import { codeOf } from '../../matterApi';
import { useMatterTranslations } from '../../i18n';
import { scanBleReader, type BleReaderView, type ReaderScanDevice } from './bluetoothApi';
import type { CodeDiscriminator } from '../setupCodeDiscriminator';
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
/** The scan error text that also explains a failed reader list, or null when only the generic title fits. */
const listErrorKey = (code: string) => {
  const key = scanErrorKey(code);
  return key === 'carrier_error' ? null : key;
};

/** A device a reader scan found, on the reader that found it. */
export interface ReaderChoice {
  readerId: number;
  device: ReaderScanDevice;
}

/**
 * The reader path of the Bluetooth step: a reader open for plugins (unavailable ones disabled), a scan of up to 10 s
 * and the Matter devices it found, the ones that fit the setup code marked. Choosing a row picks the device; when
 * exactly one device fits and none is chosen yet, the scan chooses it; a chosen device that does not fit is named.
 * Another reader drops the choice, and only the newest scan may show its result. `readersError` is the cause of a
 * reader list that could not be read (useBleReaders).
 */
export function ReaderDevicePicker({
  readers,
  readersError,
  codeDiscriminator,
  chosen,
  onChoose,
}: Readonly<{
  readers: BleReaderView[];
  readersError: string | null;
  codeDiscriminator: CodeDiscriminator | null;
  chosen: ReaderChoice | null;
  onChoose: (choice: ReaderChoice | null) => void;
}>) {
  const { t, language } = useMatterTranslations();
  const [readerId, setReaderId] = useState<number | null>(chosen?.readerId ?? null);
  const [devices, setDevices] = useState<ReaderScanDevice[] | undefined>(undefined);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  /** Counts the scans; a result whose number is not the newest is dropped. */
  const latestScan = useRef(0);
  const matches = (device: ReaderScanDevice) =>
    codeDiscriminator !== null && discriminatorMatches(device.discriminator, codeDiscriminator);
  const columns = useReaderDeviceColumns(
    matches,
    (device) => chosen?.device.address === device.address,
    (device) => readerId !== null && onChoose({ readerId, device }),
  );

  /** Scans `id`; `preselect` lets a single device that fits the code become the choice (nothing is chosen). */
  const scan = async (id: number, preselect: boolean) => {
    const mine = ++latestScan.current;
    setScanning(true);
    setScanError(null);
    try {
      const found = (await scanBleReader(id)).devices;
      if (mine !== latestScan.current) return;
      setDevices(found);
      const fitting = found.filter(matches);
      if (preselect && fitting.length === 1) onChoose({ readerId: id, device: fitting[0] });
    } catch (error) {
      if (mine !== latestScan.current) return;
      setDevices([]);
      setScanError(codeOf(error) ?? 'carrier_carrier_error');
    } finally {
      if (mine === latestScan.current) setScanning(false);
    }
  };

  if (readers.length === 0 && readersError) {
    const key = listErrorKey(readersError);
    return (
      <StatusAlert
        status="danger"
        title={t('commissioning.bluetooth.reader.listFailed')}
        data-cy="matter-reader-list-error"
      >
        {key ? t(`commissioning.bluetooth.scanError.${key}`) : null}
      </StatusAlert>
    );
  }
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
          setDevices(undefined);
          // A device of another reader cannot be reached through this one.
          onChoose(null);
          void scan(id, true);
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
                onPress={() => void scan(readerId, chosen === null)}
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
          {chosen && codeDiscriminator !== null && !matches(chosen.device) && (
            <StatusAlert
              status="warning"
              title={t('commissioning.bluetooth.mismatchTitle')}
              data-cy="matter-reader-mismatch"
            >
              {t('commissioning.bluetooth.mismatch')}
            </StatusAlert>
          )}
        </>
      )}
    </div>
  );
}
