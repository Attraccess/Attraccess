import { Chip } from '@heroui/react';
import { SignalHighIcon, SignalLowIcon, SignalMediumIcon, SignalZeroIcon } from 'lucide-react';
import { useMatterTranslations } from '../../i18n';
import type { ReaderScanDevice } from './bluetoothApi';
import { signalOf } from './signalOf';

const SIGNAL_ICONS = { strong: SignalHighIcon, medium: SignalMediumIcon, weak: SignalLowIcon, unknown: SignalZeroIcon };

/**
 * The content of one found device: its name (or address), the signal in words and the reader that found it, marked when
 * it fits the code. Technical identifiers stay out; the docs explain how a device is matched to the code.
 */
export function ReaderDeviceCard({
  device,
  readerName,
  matchesCode,
}: Readonly<{ device: ReaderScanDevice; readerName: string | undefined; matchesCode: boolean }>) {
  const { t } = useMatterTranslations();
  const signal = signalOf(device.rssi);
  const SignalIcon = SIGNAL_ICONS[signal];
  return (
    <div className="mt:flex mt:min-w-0 mt:flex-col mt:gap-1 mt:break-words">
      <span className="mt:flex mt:flex-wrap mt:items-center mt:gap-2 mt:font-medium">
        {device.name ?? device.address}
        {matchesCode && (
          <Chip color="success" variant="soft" size="sm" data-cy="matter-reader-device-match">
            {t('commissioning.bluetooth.reader.matchesCode')}
          </Chip>
        )}
      </span>
      <span className="mt:flex mt:flex-wrap mt:items-center mt:gap-x-3 mt:text-sm mt:text-muted">
        <span className="mt:inline-flex mt:items-center mt:gap-1">
          <SignalIcon size={14} aria-hidden="true" />
          {t('commissioning.bluetooth.reader.signalLabel', {
            signal: t(`commissioning.bluetooth.reader.signal.${signal}`),
          })}
        </span>
        {readerName && <span>{t('commissioning.bluetooth.reader.foundBy', { reader: readerName })}</span>}
      </span>
    </div>
  );
}
