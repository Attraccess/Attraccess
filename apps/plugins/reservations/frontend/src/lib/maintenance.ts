import type { MaintenanceSpan, TimeSpan } from './types';

/** The maintenance windows that `span` overlaps, earliest first. A window without an end never closes. */
export function maintenanceDuring(windows: MaintenanceSpan[], span: TimeSpan | null): MaintenanceSpan[] {
  if (!span) return [];
  const start = new Date(span.startTime).getTime();
  const end = new Date(span.endTime).getTime();
  return windows
    .filter(
      (window) =>
        new Date(window.startTime).getTime() < end &&
        (window.endTime === null || new Date(window.endTime).getTime() > start),
    )
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
}
