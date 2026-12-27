import { useCallback } from 'react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { DeviceTextDto } from '@attraccess/react-query-client';
import { useProviderName } from './useProviderName';

/** What a device is: the name of its provider and, if that says so, the kind of device, such as "Companion · iPad". */
export function useDeviceKind() {
  const providerName = useProviderName();
  const language = useTranslationState((state) => state.language);
  // The dot stays with the name when a narrow column wraps.
  return useCallback(
    (device: { provider: string; providerName: string; kind?: DeviceTextDto }): string =>
      [providerName(device), device.kind?.[language]].filter(Boolean).join('\u00a0· '),
    [language, providerName],
  );
}
