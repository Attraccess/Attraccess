import { useEffect, useMemo, useState } from 'react';
import { isMaintenanceUpcoming, type MaintenanceTiming } from '../utils/maintenanceState';

/** setTimeout fires at once for delays above 2^31 - 1 ms; longer waits are taken in steps. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * The time to decide which of `maintenances` are active by. It only moves when the next upcoming one starts, so a
 * view flips at that moment without re-rendering every second (a resource list shows one per resource). Used by
 * StatusChip and ResourceUsageSession.
 */
export function useMaintenanceNow(maintenances: readonly MaintenanceTiming[] | undefined): Date {
  const [now, setNow] = useState(() => new Date());

  const nextStart = useMemo(() => {
    let next: number | null = null;
    for (const maintenance of maintenances ?? []) {
      if (!isMaintenanceUpcoming(maintenance, now)) continue;
      const start = new Date(maintenance.startTime).getTime();
      if (next === null || start < next) next = start;
    }
    return next;
  }, [maintenances, now]);

  useEffect(() => {
    if (nextStart === null) return;
    const delay = Math.min(Math.max(nextStart - Date.now(), 0), MAX_TIMEOUT_MS);
    const timer = setTimeout(() => setNow(new Date()), delay);
    return () => clearTimeout(timer);
  }, [nextStart]);

  return now;
}
