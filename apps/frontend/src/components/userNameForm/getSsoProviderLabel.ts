import type { SsoAuthenticationDetail } from './getSsoAuthenticationDetails';

/** The provider's name; without it (deleted, or the providers could not be loaded) its type and number. */
export function getSsoProviderLabel(
  { providerId, providerType }: SsoAuthenticationDetail,
  providersById: ReadonlyMap<number, { name?: string }>,
): string {
  const name = providerId ? providersById.get(providerId)?.name : undefined;
  if (name) return name;
  return providerType && providerId ? `${providerType} #${providerId}` : (providerType ?? '-');
}
