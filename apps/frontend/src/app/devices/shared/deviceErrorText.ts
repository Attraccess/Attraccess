import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage, getLicenseRefusal, isNetworkRestrictedError } from '../../../../utils/apiError';

/**
 * What went wrong when a device was asked or an action was run. A 403 there means the user may not do it on this
 * device (also when its plugin's own permission is missing): `forbidden` says so in the user's language. The license
 * and a restricted network have messages of their own. A refusal that brings its `text` in both languages (such as an
 * argument that does not fit) is told in the user's.
 */
export function deviceErrorText(error: unknown, forbidden: string, language: 'en' | 'de' = 'en'): string {
  const isRefused =
    (error as ApiError | undefined)?.status === 403 && !isNetworkRestrictedError(error) && !getLicenseRefusal(error);
  if (isRefused) return forbidden;
  const text = ((error as ApiError | undefined)?.body as { text?: Partial<Record<'en' | 'de', unknown>> } | undefined)
    ?.text?.[language];
  return typeof text === 'string' ? text : getApiErrorMessage(error as ApiError | Error);
}
