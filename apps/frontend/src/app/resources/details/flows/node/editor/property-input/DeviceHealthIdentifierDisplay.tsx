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
  const { data, isError } = useDevicesGetAll();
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
  // The stored ID is never shown: while the devices load the field says so, and a device that is not among them, or
  // that cannot be loaded, is an unknown one.
  const status = device ? 'found' : data ? 'gone' : isError ? 'failed' : 'loading';
  const value =
    status === 'loading'
      ? t('deviceHealthIdentifier.loading')
      : t('deviceHealthIdentifier.value', {
          device: device?.name ?? t('deviceHealthIdentifier.unknownDevice'),
          provider: providerName,
        });
  const source = {
    found: t('deviceHealthIdentifier.setFromDevice', { device: device?.name }),
    gone: t('deviceHealthIdentifier.setFromUnknownDevice'),
    failed: t('deviceHealthIdentifier.setFromUnloadedDevice'),
    loading: t('deviceHealthIdentifier.setFromLoadingDevice'),
  }[status];

  return (
    <TextField isReadOnly className="w-full" aria-label={hideLabel ? label : undefined} value={value}>
      {hideLabel ? null : <Label>{label}</Label>}
      <Description className="block whitespace-pre-wrap">
        {description}
        {/* A help made of lines is a block: the device line follows on its own line, without a leading space. */}
        {typeof description === 'string' ? ' ' : null}
        <span className={typeof description === 'string' || !description ? undefined : 'block'}>{source}</span>
      </Description>
      <Input />
    </TextField>
  );
}
