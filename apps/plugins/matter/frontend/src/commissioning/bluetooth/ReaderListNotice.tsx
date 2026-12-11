import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../../i18n';
import type { BleReaderView } from './bluetoothApi';
import { listErrorKey } from './readerScanErrors';

/**
 * Why no reader can be used: the reader list could not be read (with its cause), none is open for plugins, or none is
 * reachable right now. Nothing when a reader is available. Shown by ReaderDevicePicker, and by BluetoothStep when
 * nothing on the page can carry the link.
 */
export function ReaderListNotice({
  readers,
  readersError,
}: Readonly<{ readers: BleReaderView[]; readersError: string | null }>) {
  const { t } = useMatterTranslations();
  if (readers.some((reader) => reader.available)) return null;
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
    <StatusAlert status="warning" data-cy="matter-reader-none-available">
      {t('commissioning.bluetooth.reader.noneAvailable')}
    </StatusAlert>
  );
}
