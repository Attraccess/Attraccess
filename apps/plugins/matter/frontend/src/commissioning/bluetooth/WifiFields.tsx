import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useMatterTranslations } from '../../i18n';

/** The contract's Wi-Fi limits (`wifiCredentialsSchema`), copied so the page does not bundle zod; constantsParity.spec. */
export const MAX_WIFI_SSID_BYTES = 32;
export const MIN_WIFI_PASSPHRASE_BYTES = 8;
export const MAX_WIFI_PASSPHRASE_BYTES = 63;
const WIFI_PSK_HEX = /^[0-9a-fA-F]{64}$/;

export const utf8Length = (text: string) => new TextEncoder().encode(text).length;
/** 1..32 bytes of UTF-8, as 802.11 allows. */
export const wifiSsidValid = (ssid: string) => ssid.length > 0 && utf8Length(ssid) <= MAX_WIFI_SSID_BYTES;
/** Empty (an open network), a WPA passphrase of 8..63 bytes of UTF-8, or the 64 hex digits of a pre-shared key. */
export const wifiPassphraseValid = (passphrase: string) => {
  if (passphrase === '' || WIFI_PSK_HEX.test(passphrase)) return true;
  const bytes = utf8Length(passphrase);
  return bytes >= MIN_WIFI_PASSPHRASE_BYTES && bytes <= MAX_WIFI_PASSPHRASE_BYTES;
};

/** Keeps password managers from offering or saving a value; the same attributes PasswordInput sets for the password. */
const PASSWORD_MANAGER_IGNORE = {
  spellCheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
  'data-form-type': 'other',
} as const;

/**
 * The Wi-Fi network the device joins. The name may be prefilled with the one last used on this page (wifiNameMemory);
 * the password never is, and neither is stored: the values live in the Bluetooth step's state until the start request
 * carries them, and reach the device only inside the encrypted pairing session. A password
 * that breaks the rule shows why once the field is left (or as soon as it is too long).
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
  const [passphraseLeft, setPassphraseLeft] = useState(false);
  const passphraseInvalid =
    !wifiPassphraseValid(passphrase) && (passphraseLeft || utf8Length(passphrase) > MAX_WIFI_PASSPHRASE_BYTES + 1);
  return (
    <fieldset className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-wifi">
      <legend className="mt:font-medium">{t('commissioning.bluetooth.wifi.title')}</legend>
      <TextField
        value={ssid}
        onChange={onSsid}
        isInvalid={ssid.length > 0 && !wifiSsidValid(ssid)}
        data-cy="matter-wifi-ssid"
      >
        <Label>{t('commissioning.bluetooth.wifi.ssid')}</Label>
        <Input autoComplete="off" {...PASSWORD_MANAGER_IGNORE} data-cy="matter-wifi-ssid-input" />
        <FieldError data-cy="matter-wifi-ssid-error">{t('commissioning.bluetooth.wifi.ssidTooLong')}</FieldError>
      </TextField>
      <PasswordInput
        label={t('commissioning.bluetooth.wifi.passphrase')}
        description={t('commissioning.bluetooth.wifi.passphraseHint')}
        value={passphrase}
        onChange={(value) => {
          setPassphraseLeft(false);
          onPassphrase(value);
        }}
        onBlur={() => setPassphraseLeft(true)}
        isInvalid={passphraseInvalid}
        errorMessage={passphraseInvalid ? t('commissioning.bluetooth.wifi.passphraseInvalid') : undefined}
        autoComplete="off"
        ignorePasswordManagers
        data-cy="matter-wifi-passphrase-input"
        toggleDataCy="matter-wifi-toggle"
      />
    </fieldset>
  );
}
