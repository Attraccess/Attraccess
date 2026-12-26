import { useCallback } from 'react';
import { useProviderName } from './useProviderName';

/** What a device is: the name of its provider and, if that says so, the kind of device, such as "Companion · iPad". */
export function useDeviceKind() {
  const providerName = useProviderName();
  // The dot stays with the name when a narrow column wraps.
  return useCallback(
    (device: { provider: string; providerName: string; kind?: string }): string =>
      [providerName(device), device.kind].filter(Boolean).join('\u00a0· '),
    [providerName],
  );
}
