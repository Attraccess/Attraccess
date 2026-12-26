import {
  getOneResourceById,
  ResourceType,
  resourceUsageCanControl,
  resourceUsageGetActiveSession,
  SupervisionMode,
} from '@attraccess/react-query-client';
import { isForbiddenError } from '../../../api/isForbiddenError';

interface Query {
  resourceId: number;
  userId?: number;
  /** The link also takes over. */
  forceTakeOver: boolean;
  /** The server has just refused the start for missing forms. */
  isRetry: boolean;
}

/**
 * Which forms a QR start has to ask: those of the start the server will see (`resolveStartRequest` in the API), from a
 * fresh read. Null when the start is known to be refused: it goes without forms, so the server's reason shows at once.
 * Rejects when the state cannot be loaded.
 */
export async function readQrStartKind({
  resourceId,
  userId,
  forceTakeOver,
  isRetry,
}: Query): Promise<'start' | 'takeover' | null> {
  const [{ data: resource }, { data: access }] = await Promise.all([
    getOneResourceById({ path: { id: resourceId }, throwOnError: true }),
    resourceUsageCanControl({ path: { resourceId }, throwOnError: true }),
  ]);
  if (
    resource.type !== ResourceType.MACHINE ||
    !access.canControl ||
    resource.supervisionMode === SupervisionMode.SUPERVISION_REQUIRED
  ) {
    return null;
  }

  let active;
  try {
    ({ data: active } = await resourceUsageGetActiveSession({ path: { resourceId }, throwOnError: true }));
  } catch (error) {
    if (!isForbiddenError(error)) throw error;
    // The viewer may not see who uses it: ask as the buttons do, and the other forms if the server refused those.
    return forceTakeOver && isRetry ? 'takeover' : 'start';
  }

  const limit = active.maxParallelSessions ?? resource.maxParallelSessions ?? 1;
  const usages = active.usages ?? (active.usage ? [active.usage] : []);
  const count = active.activeSessionCount ?? usages.length;
  if (limit > 1) {
    const isRefused = count >= limit || usages.some((usage) => usage.userId === userId);
    return isRefused ? null : 'start';
  }
  if (count === 0) return 'start';
  // A limit lowered to 1 while several sessions run leaves nothing to take over.
  return count === 1 && forceTakeOver && resource.allowTakeOver ? 'takeover' : null;
}
