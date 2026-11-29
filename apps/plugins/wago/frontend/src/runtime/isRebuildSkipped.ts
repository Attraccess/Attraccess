import type { RuntimeUpdateStatus } from '../api/client';

/**
 * The installed runtime has the server's version but another build, which is deliberately not installed. Without
 * saying so, a "current" record with two image ids reads like a stuck update.
 */
export function isRebuildSkipped(update: NonNullable<RuntimeUpdateStatus['update']>): boolean {
  return update.phase === 'current' && !!update.currentImageId && update.currentImageId !== update.desiredImageId;
}
