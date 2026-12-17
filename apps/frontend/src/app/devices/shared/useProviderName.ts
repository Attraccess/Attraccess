import { HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import { useCallback } from 'react';
import { useSharedTranslations } from './useSharedTranslations';

/** The name of a provider in the user's language. Plugins name themselves, the API's name is their own. */
export function useProviderName() {
  const { t } = useSharedTranslations();
  return useCallback(
    (device: { provider: string; providerName: string }): string =>
      device.provider === HTTP_DEVICE_PROVIDER || device.provider === MQTT_DEVICE_PROVIDER
        ? t(`providers.${device.provider}`)
        : device.providerName,
    [t],
  );
}
