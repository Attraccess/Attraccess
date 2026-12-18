import { maintenanceDuring } from '../booking-options/maintenance';
import type { MaintenanceWindow } from '../booking-options/planner';
import type { ReaderClock } from '../reader-ui/texts';
import { dayAndTime } from './format';
import { screenTexts as t } from './texts';

/** The warning for a time that overlaps a maintenance (the first one); null when it does not. Booking stays possible. */
export function maintenanceNote(
  windows: MaintenanceWindow[],
  time: { start: Date; end: Date },
  clock: ReaderClock,
): string | null {
  const [window] = maintenanceDuring(windows, time.start, time.end);
  if (!window) return null;
  return t.maintenanceFrom(
    dayAndTime(window.startTime, clock),
    window.endTime && dayAndTime(window.endTime, clock),
    clock,
  );
}
