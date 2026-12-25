import type { EntityManager } from 'typeorm';

/** Advisory lock namespace (first key of the two-key form) for the SSO link of a user. */
const SSO_LINK_LOCK = 584_402;

/** Held until the transaction ends. Taken after the lock on the SSO provider and before the administrator guard. */
export async function lockUserSsoLink(manager: EntityManager, userId: number): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [SSO_LINK_LOCK, userId]);
}
