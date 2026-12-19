import { SsoProvider, UserRole } from '@attraccess/react-query-client';

/**
 * Names the SSO providers behind the given assignments for the "Managed by SSO" banner: the provider's name, else
 * `type #id`, deduplicated and joined with ", ". The generic fallback is used only when no assignment can be named.
 */
export function getSsoProvidersLabel(
  assignments: UserRole[],
  providersById: Map<number, SsoProvider> | undefined,
  fallback: string,
): string {
  const labels = new Set<string>();
  for (const ur of assignments) {
    const name = ur.ssoProviderId ? providersById?.get(ur.ssoProviderId)?.name : undefined;
    if (name) labels.add(name);
    else if (ur.ssoProviderType && ur.ssoProviderId) labels.add(`${ur.ssoProviderType} #${ur.ssoProviderId}`);
  }
  return labels.size > 0 ? [...labels].join(', ') : fallback;
}
