import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  UseGetLicenseInformationKeyFn,
  UseGetSystemSettingsKeyFn,
  UseListLicenseKeysKeyFn,
  UseListLicenseModulesKeyFn,
} from '@attraccess/react-query-client';

/**
 * Used by LicenseKeys, AddLicenseKeyForm and the LicenseServer card (on a new key list): refetch everything that
 * depends on the stored license keys (the modules they grant included).
 */
export function useRefreshLicenseQueries() {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        [
          UseListLicenseKeysKeyFn(),
          UseGetLicenseInformationKeyFn(),
          UseListLicenseModulesKeyFn(),
          UseGetSystemSettingsKeyFn(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [queryClient],
  );
}
