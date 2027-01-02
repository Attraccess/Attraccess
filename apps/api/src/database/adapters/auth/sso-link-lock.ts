import { SSOProvider } from '@attraccess/database-entities';
import type { EntityManager } from 'typeorm';

/** Advisory lock namespace (first key of the two-key form) for the SSO link of a user. */
const SSO_LINK_LOCK = 584_403;

/** Held until the transaction ends. Taken after the lock on the SSO provider and before the administrator guard. */
export async function lockUserSsoLink(manager: EntityManager, userId: number): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [SSO_LINK_LOCK, userId]);
}

/**
 * Keeps an SSO provider from being deleted until the transaction ends, for whoever writes links or roles that refer to
 * it. Conflicts only with its deletion. Null when the provider no longer exists.
 */
export async function lockSsoProviderAgainstDeletion(
  manager: EntityManager,
  providerId: number,
): Promise<SSOProvider | null> {
  return manager
    .getRepository(SSOProvider)
    .createQueryBuilder('provider')
    .where('provider.id = :providerId', { providerId })
    .setLock('for_key_share')
    .getOne();
}
