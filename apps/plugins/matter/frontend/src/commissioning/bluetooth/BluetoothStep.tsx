import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { useMemo, useState } from 'react';
import { useMatterTranslations } from '../../i18n';
import { StepHeading } from '../StepHeading';
import type { BleCarrier, BleReaderView, BluetoothStartRequest } from './bluetoothApi';
import { BrowserDevicePicker, type BrowserChoice } from './BrowserDevicePicker';
import { discriminatorOfCode } from '../setupCodeDiscriminator';
import { ReaderDevicePicker, type ReaderChoice } from './ReaderDevicePicker';
import { bluetoothCarrierUsable, browserBluetoothSupport, browserCarrierUsable } from './bluetoothCarriers';
import type { MatterBluetoothDevice } from './webBluetoothTypes';
import { WifiFields, wifiPassphraseValid, wifiSsidValid } from './WifiFields';

/**
 * Why the flow asks for Bluetooth: the QR code names Bluetooth only, the device was not found on the network, or the
 * person chose Bluetooth while the network was being searched.
 */
export type BluetoothReason = 'qr' | 'not_found' | 'chosen';

/**
 * Commissioning over Bluetooth, shown only when the code, a network attempt or the person calls for it: who carries
 * the link (this browser or an Attractap reader), which device, and the Wi-Fi network it joins. The carrier is
 * preselected (this browser when it can, else the readers), so a person mostly confirms. When nothing here can carry
 * the link, a warning says what is needed. For a QR code that names Bluetooth only, and in that dead end, the code
 * can be searched for on the network instead (`onSearchNetwork`). The credentials stay in this component's state and
 * leave it only in the start request. `browserDevice` is the chosen Web Bluetooth device; the flow keeps it for the
 * relay while the session runs. `readersError` is the cause of a reader list that could not be read.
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
  const carrierUsable = bluetoothCarrierUsable(support, readers);
  const [carrier, setCarrier] = useState<BleCarrier>(browserUsable ? 'browser' : 'reader');
  const [browserChoice, setBrowserChoice] = useState<BrowserChoice | null>(null);
  const [readerChoice, setReaderChoice] = useState<ReaderChoice | null>(null);
  const [ssid, setSsid] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const codeDiscriminator = useMemo(() => discriminatorOfCode(setupCode), [setupCode]);

  const chosen = carrier === 'browser' ? browserChoice !== null : readerChoice !== null;
  const ready = chosen && wifiSsidValid(ssid) && wifiPassphraseValid(passphrase);

  const start = () => {
    if (!ready) return;
    const wifi = { ssid, passphrase };
    if (carrier === 'browser' && browserChoice) {
      const advertised = browserChoice.advertisement;
      onStart({ carrier, device: advertised ? { ...advertised } : {}, wifi }, browserChoice.device);
    } else if (readerChoice) {
      const { device } = readerChoice;
      onStart(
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
          wifi,
        },
        null,
      );
    }
  };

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
      <StatusAlert
        status={reason === 'not_found' ? 'warning' : 'accent'}
        title={t(`commissioning.bluetooth.reason.${reason}.title`)}
        data-cy={`matter-bluetooth-reason-${reason}`}
      >
        {t(`commissioning.bluetooth.reason.${reason}.body`)}
      </StatusAlert>
      {!carrierUsable && (
        <StatusAlert
          status="warning"
          title={t('commissioning.bluetooth.noCarrier.title')}
          data-cy="matter-bluetooth-no-carrier"
        >
          {t('commissioning.bluetooth.noCarrier.body')}
        </StatusAlert>
      )}
      <p className="mt:text-sm mt:text-muted">{t('commissioning.bluetooth.intro')}</p>
      <RadioGroup
        value={carrier}
        onChange={(value) => setCarrier(value as BleCarrier)}
        data-cy="matter-bluetooth-carrier"
      >
        <Label>{t('commissioning.bluetooth.carrier')}</Label>
        <Radio value="browser" isDisabled={!browserUsable} data-cy="matter-bluetooth-carrier-browser">
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{t('commissioning.bluetooth.browser.label')}</Label>
          </Radio.Content>
          <Description>
            {t(browserUsable ? 'commissioning.bluetooth.browser.hint' : `commissioning.bluetooth.browser.${support}`)}
          </Description>
        </Radio>
        <Radio value="reader" data-cy="matter-bluetooth-carrier-reader">
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{t('commissioning.bluetooth.reader.carrier')}</Label>
          </Radio.Content>
          <Description>{t('commissioning.bluetooth.reader.hint')}</Description>
        </Radio>
      </RadioGroup>
      {carrier === 'browser' ? (
        <BrowserDevicePicker
          support={support}
          codeDiscriminator={codeDiscriminator}
          chosen={browserChoice}
          onChoose={setBrowserChoice}
        />
      ) : (
        <ReaderDevicePicker
          readers={readers}
          readersError={readersError}
          codeDiscriminator={codeDiscriminator}
          chosen={readerChoice}
          onChoose={setReaderChoice}
        />
      )}
      <WifiFields ssid={ssid} passphrase={passphrase} onSsid={setSsid} onPassphrase={setPassphrase} />
      <p className="mt:text-sm mt:text-muted">{t('commissioning.bluetooth.security')}</p>
      <div className="mt:flex mt:flex-wrap mt:gap-2">
        <Button
          variant="primary"
          type="submit"
          isDisabled={!ready}
          isPending={starting}
          data-cy="matter-bluetooth-start"
        >
          {t('commissioning.bluetooth.start')}
        </Button>
        {(reason === 'qr' || !carrierUsable) && (
          <Button
            variant="secondary"
            onPress={onSearchNetwork}
            isDisabled={starting}
            data-cy="matter-bluetooth-search-network"
          >
            {t('commissioning.bluetooth.searchNetwork')}
          </Button>
        )}
        <Button variant="tertiary" onPress={onBack} data-cy="matter-bluetooth-back">
          {t('commissioning.bluetooth.back')}
        </Button>
      </div>
      {error && (
        <StatusAlert status="danger" title={t('commissioning.code.failed')} data-cy="matter-bluetooth-request-error">
          {error}
        </StatusAlert>
      )}
    </form>
  );
}
