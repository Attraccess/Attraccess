import { useDevicesGetAll } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useProviderName } from '../../../../../../devices/shared/useProviderName';
import type { DeviceHealthIdentifier } from './deviceHealthIdentifier';
import de from './de.json';
import en from './en.json';

/** Whether the device of a check name is among the loaded devices, no longer there, cannot be loaded, or loads. */
export type DeviceHealthIdentifierStatus = 'found' | 'gone' | 'failed' | 'loading';

export interface DeviceHealthIdentifierText {
  status: DeviceHealthIdentifierStatus;
  /** "<device name> (<provider>)", "Unknown device (<provider>)", or that the device loads. */
  value: string;
  /** The device's name, once it is found. */
  deviceName?: string;
}

/**
 * How a check name a device flow set (`device:<provider>:<deviceId>`) reads: the device's name and provider. The
 * stored ID is never shown: while the devices load it says so, and a device that is not among them, or that cannot be
 * loaded, is an unknown one. Loads the devices only for such a name; null without one.
 */
export function useDeviceHealthIdentifierText(
  identifier: DeviceHealthIdentifier | null,
): DeviceHealthIdentifierText | null {
  const { t } = useTranslations({ en, de });
  const { data, isError } = useDevicesGetAll({}, undefined, { enabled: identifier !== null });
  const nameOf = useProviderName();
  if (!identifier) return null;

  const device = data?.devices.find(
    (candidate) => candidate.provider === identifier.provider && candidate.id === identifier.deviceId,
  );
  const status: DeviceHealthIdentifierStatus = device ? 'found' : data ? 'gone' : isError ? 'failed' : 'loading';
  if (status === 'loading') return { status, value: t('deviceHealthIdentifier.loading') };

  const provider = nameOf({
    provider: identifier.provider,
    providerName:
      device?.providerName ??
      data?.providers.find((candidate) => candidate.key === identifier.provider)?.name ??
      identifier.provider,
  });
  return {
    status,
    value: t('deviceHealthIdentifier.value', {
      device: device?.name ?? t('deviceHealthIdentifier.unknownDevice'),
      provider,
    }),
    deviceName: device?.name,
  };
}
