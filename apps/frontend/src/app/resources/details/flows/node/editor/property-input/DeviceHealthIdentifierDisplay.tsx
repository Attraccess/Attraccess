import { Description, Input, Label, TextField } from '@heroui/react';
import { useDevicesGetAll } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useProviderName } from '../../../../../../devices/shared/useProviderName';
import type { DeviceHealthIdentifier } from './deviceHealthIdentifier';
import de from './de.json';
import en from './en.json';

interface Props {
  label: string;
  hideLabel?: boolean;
  /** The field's own help, followed by where the name comes from. */
  description: ReactNode;
  identifier: DeviceHealthIdentifier;
}

/**
 * The check name a device flow set (`device:<provider>:<deviceId>`), shown as the device's name and provider instead of
 * the stored text, which stays as it is.
 */
export function DeviceHealthIdentifierDisplay({ label, hideLabel, description, identifier }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { data } = useDevicesGetAll();
  const nameOf = useProviderName();
  const device = data?.devices.find(
    (candidate) => candidate.provider === identifier.provider && candidate.id === identifier.deviceId,
  );
  const providerName = nameOf({
    provider: identifier.provider,
    providerName:
      device?.providerName ??
      data?.providers.find((provider) => provider.key === identifier.provider)?.name ??
      identifier.provider,
  });
  // Until the devices are known the ID stands in for the name; a device that is not among them is unknown.
  const deviceName = device?.name ?? (data ? t('deviceHealthIdentifier.unknownDevice') : identifier.deviceId);

  return (
    <TextField
      isReadOnly
      className="w-full"
      aria-label={hideLabel ? label : undefined}
      value={t('deviceHealthIdentifier.value', { device: deviceName, provider: providerName })}
    >
      {hideLabel ? null : <Label>{label}</Label>}
      <Description className="block whitespace-pre-wrap">
        {description}
        {/* A help made of lines is a block: the device line follows on its own line, without a leading space. */}
        {typeof description === 'string' ? ' ' : null}
        <span className={typeof description === 'string' || !description ? undefined : 'block'}>
          {device || !data
            ? t('deviceHealthIdentifier.setFromDevice', { device: device?.name ?? identifier.deviceId })
            : t('deviceHealthIdentifier.setFromUnknownDevice')}
        </span>
      </Description>
      <Input />
    </TextField>
  );
}
