import { Description, Input, Label, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import type { DeviceHealthIdentifier } from './deviceHealthIdentifier';
import { useDeviceHealthIdentifierText } from './useDeviceHealthIdentifierText';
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
  const text = useDeviceHealthIdentifierText(identifier);
  // Always there for an identifier; the check only tells the type so.
  if (!text) return null;
  const source = {
    found: t('deviceHealthIdentifier.setFromDevice', { device: text.deviceName }),
    gone: t('deviceHealthIdentifier.setFromUnknownDevice'),
    failed: t('deviceHealthIdentifier.setFromUnloadedDevice'),
    loading: t('deviceHealthIdentifier.setFromLoadingDevice'),
  }[text.status];

  return (
    <TextField isReadOnly className="w-full" aria-label={hideLabel ? label : undefined} value={text.value}>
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
