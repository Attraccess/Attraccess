import {
  PluginStorageConflict,
  type PluginPersistenceContext,
  type PluginTransactionScope,
} from '@attraccess/plugins-backend-sdk';

const TRIES = 3;

/** A transaction that the database gave up on because another one came first is run again. */
export async function atomically<T>(
  persistence: PluginPersistenceContext,
  work: (scope: PluginTransactionScope) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await persistence.transaction(work);
    } catch (error) {
      if (!(error instanceof PluginStorageConflict) || attempt >= TRIES) throw error;
    }
  }
}
