import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { BookingChip } from './BookingChip';
import { laneLayout, placeOnDay, type HourWindow } from './calendarPeriod';

const LANE_REM = 1.75;

/** One resource's day as a timeline: bars at their times, overlapping ones on separate lanes. */
export function ResourceTimeline({
  items,
  day,
  timezone,
  showUser,
  window,
}: Readonly<{ items: Reservation[]; day: string; timezone: string | null; showUser: boolean; window: HourWindow }>) {
  const format = useFormatters(timezone);
  const lanes = laneLayout(items);
  const laneCount = Math.max(1, ...[...lanes.values()].map((entry) => entry.lanes));
  return (
    <div
      role="gridcell"
      className="rv:relative rv:border-t rv:border-l rv:border-separator"
      style={{ minHeight: `${laneCount * LANE_REM + 0.5}rem` }}
    >
      {items.map((booking) => {
        const { offset, size } = placeOnDay(booking, day, window, format.zone);
        const lane = lanes.get(booking.id)?.lane ?? 0;
        return (
          <BookingChip
            key={booking.id}
            reservation={booking}
            timezone={timezone}
            showUser={showUser}
            hideResource
            className="rv:absolute"
            style={{ left: `${offset}%`, width: `max(${size}%, 0.5rem)`, top: `${lane * LANE_REM + 0.25}rem` }}
          />
        );
      })}
    </div>
  );
}
