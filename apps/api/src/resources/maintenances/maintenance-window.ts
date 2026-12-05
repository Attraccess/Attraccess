import type { ResourceMaintenanceRecord } from '@attraccess/application-models';

/**
 * The end of a maintenance's window as of `now`: completedAt once finished; the estimated endTime while unfinished
 * and still ahead; otherwise null (open-ended), because an unfinished maintenance stays active past its estimate.
 */
export function maintenanceWindowEnd(
  maintenance: Pick<ResourceMaintenanceRecord, 'endTime' | 'completedAt'>,
  now: Date,
): Date | null {
  if (maintenance.completedAt) return new Date(maintenance.completedAt);
  if (maintenance.endTime && new Date(maintenance.endTime) > now) return new Date(maintenance.endTime);
  return null;
}
