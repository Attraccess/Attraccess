import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup, Spinner } from '@heroui/react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { codeOf } from '../../matterApi';
import { useMatterTranslations } from '../../i18n';
import type { BleReaderView, ReaderScanDevice } from './bluetoothApi';
import { scanReaderShared } from './sharedReaderScan';
import type { CodeDiscriminator } from '../setupCodeDiscriminator';
import { discriminatorMatches } from './matterServiceData';
import { scanErrorKey } from './readerScanErrors';
import { ReaderListNotice } from './ReaderListNotice';
import { ReaderDeviceCard } from './ReaderDeviceCard';
import { sortReaderDevices } from './sortReaderDevices';

/**
 * About 6 rows of cards (about 88 px each with their spacing), at most 60 % of the screen so a phone keeps room for the
 * page around it; a longer grid scrolls inside it.
 */
const MAX_LIST_HEIGHT = 'min(36rem, 60dvh)';

/** A device a reader scan found, on the reader that found it. */
export interface ReaderChoice {
  readerId: number;
  device: ReaderScanDevice;
}

/**
 * The reader path of the Bluetooth step: a reader open for plugins, a scan of up to 10 s and the Matter devices it
 * found, the ones that fit the setup code marked. A single available reader is used and scanned at once, without a
 * choice; with several, the person picks one (unavailable ones disabled). The cards are sorted strongest signal first,
 * and clicking one picks it; when exactly one device fits and none is chosen yet, the scan chooses it; a chosen device that does
 * not fit is named. Another reader drops the choice, and only the newest scan may show its result. `readersError` is
 * the cause of a reader list that could not be read (useBleReaders).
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
  const { t } = useMatterTranslations();
  const available = readers.filter((reader) => reader.available);
  /** The only reader that can be used: no choice to make. */
  const only = available.length === 1 ? available[0] : null;
  const [readerId, setReaderId] = useState<number | null>(chosen?.readerId ?? only?.readerId ?? null);
  const [devices, setDevices] = useState<ReaderScanDevice[] | undefined>(undefined);
  const devicesLabelId = useId();
  const sortedDevices = useMemo(() => (devices === undefined ? undefined : sortReaderDevices(devices)), [devices]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  /** Counts the scans; a result whose number is not the newest is dropped. */
  const latestScan = useRef(0);
  /** The choice now: a device picked while a scan ran is not replaced by that scan's preselection. */
  const chosenNow = useRef(chosen);
  chosenNow.current = chosen;
  const matches = (device: ReaderScanDevice) =>
    codeDiscriminator !== null && discriminatorMatches(device.discriminator, codeDiscriminator);
  /** Scans `id`; `preselect` lets a single device that fits the code become the choice (nothing is chosen). */
  const scan = async (id: number, preselect: boolean) => {
    const mine = ++latestScan.current;
    setScanning(true);
    setScanError(null);
    try {
      const found = (await scanReaderShared(id)).devices;
      if (mine !== latestScan.current) return;
      setDevices(found);
      const fitting = found.filter(matches);
      if (preselect && chosenNow.current === null && fitting.length === 1)
        onChoose({ readerId: id, device: fitting[0] });
    } catch (error) {
      if (mine !== latestScan.current) return;
      setDevices([]);
      setScanError(codeOf(error) ?? 'carrier_carrier_error');
    } finally {
      if (mine === latestScan.current) setScanning(false);
    }
  };

  // The only reader is scanned as soon as the step shows, as if it had been chosen; a choice made before is kept.
  useEffect(() => {
    if (only && readerId === only.readerId && devices === undefined && !scanning)
      void scan(only.readerId, chosen === null);
  }, [only?.readerId]);

  const readerName = readers.find((reader) => reader.readerId === readerId)?.name;

  if (available.length === 0) return <ReaderListNotice readers={readers} readersError={readersError} />;

  return (
    <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-reader-picker">
      {/* The only reader is named in the step's carrier line (BluetoothStep); a choice is offered only for several. */}
      {!only && (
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
      )}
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
          <Button
            size="sm"
            variant="secondary"
            className="mt:self-start"
            isPending={scanning}
            onPress={() => void scan(readerId, chosen === null)}
            data-cy="matter-reader-scan"
          >
            {t('commissioning.bluetooth.reader.scanAgain')}
          </Button>
          {/* Search again keeps the devices found before in view; the button shows the scan. */}
          {sortedDevices === undefined || (scanning && sortedDevices.length === 0) ? (
            <div className="mt:flex mt:items-center mt:gap-2 mt:text-muted" role="status">
              <Spinner size="sm" />
              {t('commissioning.bluetooth.reader.scanning')}
            </div>
          ) : sortedDevices.length === 0 ? (
            <p className="mt:text-muted">
              {scanError ? t('commissioning.bluetooth.reader.noResults') : t('commissioning.bluetooth.reader.empty')}
            </p>
          ) : (
            <>
              <span id={devicesLabelId} className="mt:text-sm mt:font-medium">
                {t('commissioning.bluetooth.reader.table')}
              </span>
              <SelectableCardList<ReaderScanDevice>
                aria-labelledby={devicesLabelId}
                data-cy="matter-reader-devices"
                items={sortedDevices}
                getItemId={(device) => device.address}
                getItemTextValue={(device) => device.name ?? device.address}
                getItemDataCy={(device) => `matter-reader-device-${device.address}`}
                renderItem={(device) => (
                  <ReaderDeviceCard device={device} readerName={readerName} matchesCode={matches(device)} />
                )}
                selectionMode="single"
                selectedId={chosen?.device.address ?? null}
                onSelectionChange={(address) => {
                  const device = sortedDevices.find((candidate) => candidate.address === address);
                  if (device) onChoose({ readerId, device });
                }}
                maxHeight={MAX_LIST_HEIGHT}
              />
            </>
          )}
          {chosen && codeDiscriminator !== null && !matches(chosen.device) && (
            <StatusAlert status="warning" data-cy="matter-reader-mismatch">
              {t('commissioning.bluetooth.mismatch')}
            </StatusAlert>
          )}
        </>
      )}
    </div>
  );
}
