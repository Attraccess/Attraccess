import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { useMemo, useState } from 'react';
import { useMatterTranslations } from '../../i18n';
import { StepHeading } from '../StepHeading';
import type { BleCarrier, BleReaderView, BluetoothStartRequest } from './bluetoothApi';
import { BrowserDevicePicker, type BrowserChoice } from './BrowserDevicePicker';
import { discriminatorOfCode } from '../setupCodeDiscriminator';
import { ReaderDevicePicker, type ReaderChoice } from './ReaderDevicePicker';
import { webBluetoothSupport } from './webBluetooth';
import type { MatterBluetoothDevice } from './webBluetoothTypes';
import { WifiFields, wifiPassphraseValid, wifiSsidValid } from './WifiFields';

/** Why the flow asks for Bluetooth: the QR code names Bluetooth only, or the device was not found on the network. */
export type BluetoothReason = 'qr' | 'not_found';

/**
 * Commissioning over Bluetooth, shown only when the code or a network attempt calls for it: who carries the link (this browser or an Attractap reader), which device, and the
 * Wi-Fi network it joins. The carrier is preselected (this browser when it can, else the readers), so a person mostly
 * confirms. The credentials stay in this component's state and leave it only in the start request.
 * `browserDevice` is the chosen Web Bluetooth device; the flow keeps it for the relay while the session runs.
 */
export function BluetoothStep({
  setupCode,
  reason,
  readers,
  starting,
  error,
  onStart,
  onBack,
}: Readonly<{
  setupCode: string;
  reason: BluetoothReason;
  readers: BleReaderView[];
  starting: boolean;
  error: string | null;
  onStart: (request: BluetoothStartRequest, browserDevice: MatterBluetoothDevice | null) => void;
  onBack: () => void;
}>) {
  const { t } = useMatterTranslations();
  const support = useMemo(() => webBluetoothSupport({ isSecureContext: window.isSecureContext, navigator }), []);
  const browserUsable = support === 'supported' || support === 'best_effort';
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
