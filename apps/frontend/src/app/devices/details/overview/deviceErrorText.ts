import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage, getLicenseRefusal, isNetworkRestrictedError } from '../../../../utils/apiError';

/**
 * What went wrong when a device was asked or an action was run. A 403 there means the user may not do it on this
 * device (also when its plugin's own permission is missing): `forbidden` says so in the user's language. The license
 * and a restricted network have messages of their own.
 */
export function deviceErrorText(error: unknown, forbidden: string): string {
  const isRefused =
    (error as ApiError | undefined)?.status === 403 && !isNetworkRestrictedError(error) && !getLicenseRefusal(error);
  return isRefused ? forbidden : getApiErrorMessage(error as ApiError | Error);
}
