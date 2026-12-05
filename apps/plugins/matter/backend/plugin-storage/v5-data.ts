// Data step of storage version 5 (ATT-1009). Before the profile catalogue, attributes the plugin did not name were
// stored as `<cluster>.attr<id>`; reports of the attributes the catalogue names now go to named keys, so those rows
// would never update again (hidden, but stale, and counted in the endpoint's value quality). Primary profile keys from
// before the catalogue are rewritten to their catalogue keys; the next reconciliation re-derives them anyway.
import type { PluginStorageDataStepContext } from '@attraccess/plugins-backend-sdk';
import { ATTRIBUTE, LEGACY_PRIMARY_PROFILES } from '../../shared/profiles';

/** The unnamed state keys of every attribute the catalogue now names. */
export const SUPERSEDED_STATE_KEYS: readonly string[] = Object.entries(ATTRIBUTE).flatMap(([cluster, attributes]) =>
  Object.values(attributes as Record<string, number>).map((id) => `${cluster}.attr${id}`),
);

export async function profileCatalogueData({ tables }: PluginStorageDataStepContext): Promise<void> {
  await tables.endpointState.delete({ stateKey: { in: [...SUPERSEDED_STATE_KEYS] } });
  for (const [legacy, key] of Object.entries(LEGACY_PRIMARY_PROFILES)) {
    await tables.endpoints.update({ profile: legacy }, { profile: key });
  }
}
