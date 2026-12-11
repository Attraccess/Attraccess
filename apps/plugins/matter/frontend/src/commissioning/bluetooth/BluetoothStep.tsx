import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMemo, useState } from 'react';
import { useMatterTranslations } from '../../i18n';
import { StepHeading } from '../StepHeading';
import { discriminatorOfCode } from '../setupCodeDiscriminator';
import { discriminatorMatches } from './matterServiceData';
import type { BleCarrier, BleReaderView, BluetoothStartRequest } from './bluetoothApi';
import { bluetoothCarrierUsable, browserBluetoothSupport, browserCarrierUsable } from './bluetoothCarriers';
import { BrowserChooserNotices } from './BrowserChooserNotices';
import { ReaderDevicePicker, type ReaderChoice } from './ReaderDevicePicker';
import { ReaderListNotice } from './ReaderListNotice';
import { useBrowserDeviceChooser, type BrowserChoice } from './useBrowserDeviceChooser';
import type { MatterBluetoothDevice } from './webBluetoothTypes';
import { WifiFields, wifiPassphraseValid, wifiSsidValid } from './WifiFields';
import { rememberedWifiName, rememberWifiName } from './wifiNameMemory';

/**
 * Why the flow asks for Bluetooth: the QR code names Bluetooth only, the device was not found on the network, or the
 * person chose Bluetooth while the network was being searched. Only "not found" needs saying: in the other cases the
 * heading is the whole story.
 */
export type BluetoothReason = 'qr' | 'not_found' | 'chosen';

/**
 * Adding a device over Bluetooth, on one screen: the Wi-Fi network the device joins, then one action. Through this
 * browser that action opens the browser's device chooser and starts as soon as a device is chosen; through a reader
 * it starts with the device the scan found (useBrowserDeviceChooser, ReaderDevicePicker). The carrier is picked for the
 * person (this browser when it can, else the readers) and named, with a switch only when the other one can be used too.
 * When nothing here can carry the link, the step says what is needed instead of showing fields that cannot work. "Search
 * on the network instead" and "Back" stay as secondary ways out. The credentials stay in this component's state and
 * leave it only in the start request; the Wi-Fi name (never the password) is kept in page memory for the next device.
 */
export function BluetoothStep({
  setupCode,
  reason,
  readers,
  readersError,
  starting,
  error,
  onStart,
  onSearchNetwork,
  onBack,
}: Readonly<{
  setupCode: string;
  reason: BluetoothReason;
  readers: BleReaderView[];
  readersError: string | null;
  starting: boolean;
  error: string | null;
  onStart: (request: BluetoothStartRequest, browserDevice: MatterBluetoothDevice | null) => void;
  onSearchNetwork: () => void;
  onBack: () => void;
}>) {
  const { t } = useMatterTranslations();
  const support = useMemo(browserBluetoothSupport, []);
  const browserUsable = browserCarrierUsable(support);
  const availableReaders = readers.filter((reader) => reader.available);
  const readerUsable = availableReaders.length > 0;
  /** The only reader that can be used: the carrier line names it, and the picker scans it without a choice. */
  const onlyReader = availableReaders.length === 1 ? availableReaders[0] : null;
  const carrierUsable = bluetoothCarrierUsable(support, readers);
  const [carrier, setCarrier] = useState<BleCarrier>(browserUsable ? 'browser' : 'reader');
  const [readerChoice, setReaderChoice] = useState<ReaderChoice | null>(null);
  const [ssid, setSsid] = useState(rememberedWifiName);
  const [passphrase, setPassphrase] = useState('');
  const codeDiscriminator = useMemo(() => discriminatorOfCode(setupCode), [setupCode]);
  const wifiReady = wifiSsidValid(ssid) && wifiPassphraseValid(passphrase);

  const send = (request: BluetoothStartRequest, device: MatterBluetoothDevice | null) => {
    rememberWifiName(ssid);
    onStart(request, device);
  };
  const startWithBrowserDevice = ({ device, advertisement }: BrowserChoice) =>
    send({ carrier: 'browser', device: advertisement ? { ...advertisement } : {}, wifi: { ssid, passphrase } }, device);
  const chooser = useBrowserDeviceChooser(codeDiscriminator, startWithBrowserDevice);

  // A reader device whose advertisement names another device than the code is held back, as on the browser path.
  const readerReady =
    readerChoice !== null && discriminatorMatches(readerChoice.device.discriminator, codeDiscriminator);
  const ready = wifiReady && (carrier === 'browser' || readerReady);
  const start = () => {
    if (!ready || starting || chooser.busy) return;
    if (carrier === 'browser') return void chooser.choose();
    if (!readerChoice) return;
    const { device } = readerChoice;
    send(
      {
        carrier: 'reader',
        readerId: readerChoice.readerId,
        device: {
          address: device.address,
          addressType: device.addressType,
          discriminator: device.discriminator,
          vendorId: device.vendorId,
          productId: device.productId,
        },
        wifi: { ssid, passphrase },
      },
      null,
    );
  };

  const other: BleCarrier = carrier === 'browser' ? 'reader' : 'browser';
  const canSwitch = browserUsable && readerUsable;
  const ways = (
    <>
      {(reason === 'qr' || !carrierUsable) && (
        <Button
          variant="tertiary"
          onPress={onSearchNetwork}
          isDisabled={starting || chooser.busy}
          data-cy="matter-bluetooth-search-network"
        >
          {t('commissioning.bluetooth.searchNetwork')}
        </Button>
      )}
      <Button variant="tertiary" onPress={onBack} isDisabled={chooser.busy} data-cy="matter-bluetooth-back">
        {t('commissioning.bluetooth.back')}
      </Button>
    </>
  );

  return (
    <form
      className="mt:flex mt:flex-col mt:gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
      data-cy="matter-bluetooth-step"
    >
      <StepHeading>{t('commissioning.bluetooth.title')}</StepHeading>
      {reason === 'not_found' && (
        <StatusAlert status="accent" data-cy="matter-bluetooth-reason-not_found">
          {t('commissioning.bluetooth.notFound')}
        </StatusAlert>
      )}
      {!carrierUsable ? (
        <>
          <StatusAlert
            status="warning"
            title={t('commissioning.bluetooth.noCarrier.title')}
            data-cy="matter-bluetooth-no-carrier"
          >
            {t(
              support === 'insecure'
                ? 'commissioning.bluetooth.noCarrier.insecure'
                : 'commissioning.bluetooth.noCarrier.body',
            )}
          </StatusAlert>
          {/* Readers exist (all offline) or could not be listed: say so. With none, the text above covers it. */}
          {(readers.length > 0 || readersError) && <ReaderListNotice readers={readers} readersError={readersError} />}
          <div className="mt:flex mt:flex-wrap mt:gap-2">{ways}</div>
        </>
      ) : (
        <>
          <div
            className="mt:flex mt:flex-wrap mt:items-center mt:gap-2 mt:text-sm"
            data-cy="matter-bluetooth-carrier"
            data-carrier={carrier}
          >
            <span>
              {carrier === 'reader' && onlyReader
                ? t('commissioning.bluetooth.via.readerNamed', { reader: onlyReader.name })
                : t(`commissioning.bluetooth.via.${carrier}`)}
            </span>
            {canSwitch && (
              <Button
                size="sm"
                variant="tertiary"
                isDisabled={starting || chooser.busy}
                onPress={() => setCarrier(other)}
                data-cy="matter-bluetooth-carrier-switch"
              >
                {t(`commissioning.bluetooth.use.${other}`)}
              </Button>
            )}
          </div>
          <WifiFields ssid={ssid} passphrase={passphrase} onSsid={setSsid} onPassphrase={setPassphrase} />
          {carrier === 'reader' ? (
            <ReaderDevicePicker
              readers={readers}
              readersError={readersError}
              codeDiscriminator={codeDiscriminator}
              chosen={readerChoice}
              onChoose={setReaderChoice}
            />
          ) : (
            <BrowserChooserNotices support={support} problem={chooser.problem} mismatch={chooser.mismatch} />
          )}
          <div className="mt:flex mt:flex-wrap mt:gap-2">
            <Button
              variant="primary"
              type="submit"
              isDisabled={!ready}
              isPending={starting || chooser.busy}
              data-cy="matter-bluetooth-start"
            >
              {t(carrier === 'browser' ? 'commissioning.bluetooth.chooseAndStart' : 'commissioning.bluetooth.start')}
            </Button>
            {ways}
          </div>
        </>
      )}
      {error && (
        <StatusAlert status="danger" title={t('commissioning.code.failed')} data-cy="matter-bluetooth-request-error">
          {error}
        </StatusAlert>
      )}
    </form>
  );
}
