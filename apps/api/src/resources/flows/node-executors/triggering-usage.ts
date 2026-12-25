import type { UsageSession } from '@attraccess/application-models';
import type { TransactionContext } from '../../../database/transaction-context';
import { getSessionCapacity } from '../../usage/sessions/active-usage';
import type { ResourceUsageService } from '../../usage/sessions/resource-usage.service';

/** The usage id a flow payload names: `usageId` (button presses) wins over a usage payload's generic `id`. */
export function triggeringUsageId(input: object): number | undefined {
  const isUsageId = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
  const record = input as { usageId?: unknown; id?: unknown };
  if (isUsageId(record.usageId)) return record.usageId;
  return isUsageId(record.id) ? record.id : undefined;
}

export interface TriggeringUsage {
  /** The usage id named by the payload, whether or not it is still active. */
  triggeringId: number | undefined;
  /** The active session to act on; undefined when nothing must be touched. */
  session: UsageSession | undefined;
}

/**
 * The session the End session node acts on outside a usage lifecycle. Lifecycle runs target their candidate instead.
 * Not for billing: Add billing item never falls back to the newest session when the payload names one, also on a
 * machine limited to one session (see `BillingSetAdditionalItemsExecutor`).
 *
 * - The payload names an active session: that session.
 * - The payload names a part that a project switch moved on from: the running continuation of that session.
 * - The payload names a session that is no longer active on a machine shared by several people: none, so
 *   a late node (e.g. after a wait) never acts on somebody else's session.
 * - Otherwise (no session named, or a machine limited to one session): the newest session, as before.
 */
export async function resolveTriggeringUsage(
  resourceUsageService: Pick<ResourceUsageService, 'getActiveSessionsForResource' | 'findLatestPartId'>,
  resourceId: number,
  input: object,
  manager?: TransactionContext,
): Promise<TriggeringUsage> {
  const triggeringId = triggeringUsageId(input);
  const sessions = await resourceUsageService.getActiveSessionsForResource(resourceId, manager);
  const triggering = triggeringId === undefined ? undefined : sessions.find(({ id }) => id === triggeringId);
  if (triggering) return { triggeringId, session: triggering };
  const resource = sessions[0]?.resource;
  const sharedMachine = resource ? getSessionCapacity(resource, sessions.length).maxParallelSessions > 1 : false;
  if (triggeringId !== undefined && sharedMachine) {
    const latestId = await resourceUsageService.findLatestPartId(triggeringId, manager);
    return { triggeringId, session: sessions.find(({ id }) => id === latestId) };
  }
  return { triggeringId, session: sessions[sessions.length - 1] };
}
