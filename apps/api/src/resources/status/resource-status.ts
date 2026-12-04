/**
 * A resource's state at a glance, in the order {@link deriveResourceStatus} ranks them (last wins). These values are
 * also the published SCADA `resource.status` contract (`RESOURCE_STATUS_CODES`): never rename or remove one.
 */
export const RESOURCE_STATUSES = ['free', 'in_use', 'out_of_order', 'maintenance'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export interface ResourceStatusFacts {
  /** A maintenance is running now (scheduled future maintenance does not count). */
  inMaintenance: boolean;
  /** At least one health entry reports the resource unhealthy. */
  outOfOrder: boolean;
  activeSessionCount: number;
}

/**
 * The one precedence rule for a resource's status: maintenance > out_of_order > in_use > free. The SCADA feed and
 * the status API both use it, so they cannot drift apart.
 */
export function deriveResourceStatus({
  inMaintenance,
  outOfOrder,
  activeSessionCount,
}: ResourceStatusFacts): ResourceStatus {
  if (inMaintenance) return 'maintenance';
  if (outOfOrder) return 'out_of_order';
  return activeSessionCount > 0 ? 'in_use' : 'free';
}
