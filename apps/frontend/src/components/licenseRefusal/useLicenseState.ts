import { useGetLicenseInformation, type LicenseDataDto } from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';

export interface LicenseState {
  /** The license, once one has been read. */
  license: LicenseDataDto | undefined;
  /** True while this mount waits for the first answer, and for good while signed out (no request is sent then). */
  isLoading: boolean;
}

/** The shared license query behind `useModuleLicense` and `useLicensedModules`; disabled while signed out. */
export function useLicenseState(): LicenseState {
  const { isAuthenticated } = useAuth();
  const query = useGetLicenseInformation({}, undefined, { enabled: isAuthenticated });
  // Read only `data` when there is a license: a caller that mounts with the license cached then does not re-render on
  // every refetch (tracked query properties).
  if (query.data) return { license: query.data, isLoading: false };
  const { isPending, failureCount, isFetchedAfterMount, fetchStatus } = query;
  // A refetch of a query without data resets `failureCount`; `isFetchedAfterMount` stays true once a request of this
  // mount has failed. An error left in the cache from before (e.g. the 401 while signed out) does not count.
  const isFirstFetch = isPending && fetchStatus !== 'paused' && !failureCount && !isFetchedAfterMount;
  return { license: undefined, isLoading: isFirstFetch };
}
