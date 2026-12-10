import { Button } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, TextField } from '@heroui/react';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { useState } from 'react';
import { useMatterTranslations } from '../../i18n';

const utf8Length = (text: string) => new TextEncoder().encode(text).length;
export const wifiSsidValid = (ssid: string) => ssid.length > 0 && utf8Length(ssid) <= 32;
export const wifiPassphraseValid = (passphrase: string) => utf8Length(passphrase) <= 64;

/**
 * The Wi-Fi network the device joins. Never prefilled and never stored: the values live in the Bluetooth step's state
 * until the start request carries them, and reach the device only inside the encrypted pairing session.
 */
export function WifiFields({
  ssid,
  passphrase,
  onSsid,
  onPassphrase,
}: Readonly<{
  ssid: string;
  passphrase: string;
  onSsid: (value: string) => void;
  onPassphrase: (value: string) => void;
}>) {
  const { t } = useMatterTranslations();
  const [shown, setShown] = useState(false);
  return (
    <fieldset className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-wifi">
      <legend className="mt:font-medium">{t('commissioning.bluetooth.wifi.title')}</legend>
      <p className="mt:text-sm mt:text-muted">{t('commissioning.bluetooth.wifi.hint')}</p>
      <TextField
        value={ssid}
        onChange={onSsid}
        isInvalid={ssid.length > 0 && !wifiSsidValid(ssid)}
        data-cy="matter-wifi-ssid"
      >
        <Label>{t('commissioning.bluetooth.wifi.ssid')}</Label>
        <Input autoComplete="off" spellCheck={false} data-1p-ignore data-cy="matter-wifi-ssid-input" />
      </TextField>
      <div className="mt:flex mt:items-end mt:gap-2">
        <TextField
          className="mt:grow"
          type={shown ? 'text' : 'password'}
          value={passphrase}
          onChange={onPassphrase}
          isInvalid={!wifiPassphraseValid(passphrase)}
          data-cy="matter-wifi-passphrase"
        >
          <Label>{t('commissioning.bluetooth.wifi.passphrase')}</Label>
          <Input autoComplete="new-password" spellCheck={false} data-1p-ignore data-cy="matter-wifi-passphrase-input" />
          <Description>{t('commissioning.bluetooth.wifi.passphraseHint')}</Description>
        </TextField>
        <Button
          isIconOnly
          variant="tertiary"
          aria-label={t(shown ? 'commissioning.bluetooth.wifi.hide' : 'commissioning.bluetooth.wifi.show')}
          aria-pressed={shown}
          onPress={() => setShown((value) => !value)}
          data-cy="matter-wifi-toggle"
        >
          {shown ? <EyeOffIcon className="mt:h-4 mt:w-4" /> : <EyeIcon className="mt:h-4 mt:w-4" />}
        </Button>
      </div>
    </fieldset>
  );
}
