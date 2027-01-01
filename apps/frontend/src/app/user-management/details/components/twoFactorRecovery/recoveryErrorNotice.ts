import type { ReactNode } from 'react';
import type { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import { getTranslationKeyForApiError } from '../../../../../utils/apiError';
import { formatRetryWait, getRetryAfterSeconds } from '../../../../../utils/retryAfterSeconds';

export interface RecoveryErrorNotice {
  title: string;
  description: string;
}

/** API errors whose shared wording addresses the signed-in user; here they are about the user being recovered. */
const ADMIN_CONTEXT_KEYS: Record<string, string> = {
  'api.TwoFactorNotEnabled': 'errors.notEnabled',
};

/**
 * Translates a refusal of the recovery API with the `api` translations. A refusal because of a recent password reset
 * carries `blockedUntil`; its date is added to the description.
 */
export function recoveryErrorNotice(
  error: unknown,
  t: TFunction,
  tExists: TExists,
  formatDateTime: (date: string) => ReactNode,
): RecoveryErrorNotice {
  const { key: apiKey, errorMessage } = getTranslationKeyForApiError({
    error: error as ApiError,
    t,
    tExists,
    baseTranslationKey: 'api',
    fallbackKey: 'generic',
  });
  const key = ADMIN_CONTEXT_KEYS[apiKey] ?? apiKey;
  const blockedUntil = ((error as ApiError).body as { blockedUntil?: unknown } | undefined)?.blockedUntil;
  const description = t(key + '.description', {
    error: errorMessage,
    wait: formatRetryWait(getRetryAfterSeconds(error as ApiError)),
  });
  return {
    title: t(key + '.title'),
    description:
      typeof blockedUntil === 'string'
        ? `${description} ${t('errors.blockedUntil', { date: String(formatDateTime(blockedUntil)) })}`
        : description,
  };
}
