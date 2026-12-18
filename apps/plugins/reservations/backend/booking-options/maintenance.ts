import type { MaintenanceWindow } from './planner';

/** The windows the time [start, end) overlaps. An end of null: no known end, the window never closes. */
export const maintenanceDuring = (windows: MaintenanceWindow[], start: Date, end: Date): MaintenanceWindow[] =>
  windows.filter((window) => window.startTime < end && (window.endTime === null || window.endTime > start));
