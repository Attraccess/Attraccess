/**
 * Where a maintenance stands at a given time. Mirrors the API's rule: a maintenance is active from its start until
 * someone finishes it (completedAt). Its endTime is only the expected end and never ends it.
 */
export interface MaintenanceTiming {
  startTime: string | Date;
  endTime?: string | Date | null;
  completedAt?: string | Date | null;
}

const time = (value: string | Date) => new Date(value).getTime();

/** Finished: someone marked it done. */
export function isMaintenancePast(maintenance: MaintenanceTiming): boolean {
  return maintenance.completedAt != null;
}

/** Started and not finished, whatever the expected end says. */
export function isMaintenanceActive(maintenance: MaintenanceTiming, now: Date): boolean {
  return !isMaintenancePast(maintenance) && time(maintenance.startTime) <= now.getTime();
}

/** Not started yet and not finished. */
export function isMaintenanceUpcoming(maintenance: MaintenanceTiming, now: Date): boolean {
  return !isMaintenancePast(maintenance) && time(maintenance.startTime) > now.getTime();
}

/** Active although its expected end has passed. */
export function isMaintenanceOverdue(maintenance: MaintenanceTiming, now: Date): boolean {
  return (
    isMaintenanceActive(maintenance, now) && maintenance.endTime != null && time(maintenance.endTime) < now.getTime()
  );
}
