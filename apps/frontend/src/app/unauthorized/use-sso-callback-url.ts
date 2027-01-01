import type { SsoProviderType } from '@attraccess/react-query-client';
import { getBaseUrl } from '../../api';
import { useMemo } from 'react';

export function useCallbackURL(providerId: number, providerType: SsoProviderType, redirectTo?: string) {
  return useMemo(() => {
    const apiBaseUrl = getBaseUrl();
    // The error of an earlier attempt is not part of the page to come back to.
    const page = new URL(redirectTo ?? window.location.href);
    page.searchParams.delete('ssoError');

    return `${apiBaseUrl}/api/auth/sso/${providerType}/${providerId}/login?redirectTo=${encodeURIComponent(page.toString())}`;
  }, [providerId, providerType, redirectTo]);
}
