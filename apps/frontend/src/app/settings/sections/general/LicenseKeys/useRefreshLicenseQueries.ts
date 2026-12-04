import { useQueryClient } from '@tanstack/react-query';
import {
  UseGetLicenseInformationKeyFn,
  UseGetSystemSettingsKeyFn,
  UseListLicenseKeysKeyFn,
} from '@attraccess/react-query-client';

/** Used by LicenseKeys and AddLicenseKeyDialog: refetch everything that depends on the stored license keys. */
export function useRefreshLicenseQueries() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [UseListLicenseKeysKeyFn(), UseGetLicenseInformationKeyFn(), UseGetSystemSettingsKeyFn()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}
