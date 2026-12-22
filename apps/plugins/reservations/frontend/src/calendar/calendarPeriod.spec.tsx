import { describe, expect, it } from 'vitest';
import { reservationFixture } from '../test-utils';
import type { Reservation } from '../lib/types';
import { bookingsOnDay, hourWindowOf, laneLayout, periodOf, placeOnDay, shiftDate, weekdayOf } from './calendarPeriod';

const ZONE = 'Europe/Berlin';
const booking = (id: number, start: string, end: string) =>
  reservationFixture({ id, startTime: start, endTime: end }) as Reservation;

describe('calendar periods', () => {
  it('shows a day, a Monday-to-Sunday week, and the whole weeks around a month', () => {
    expect(periodOf('day', '2030-01-15', ZONE)).toEqual({
      days: ['2030-01-15'],
      from: new Date('2030-01-14T23:00:00Z'),
      to: new Date('2030-01-15T23:00:00Z'),
    });
    const week = periodOf('week', '2030-01-15', ZONE);
    expect(week.days[0]).toBe('2030-01-14');
    expect(week.days).toHaveLength(7);
    expect(week.to).toEqual(new Date('2030-01-20T23:00:00Z'));
    const month = periodOf('month', '2030-01-15', ZONE);
    expect(month.days[0]).toBe('2029-12-31');
    expect(month.days[month.days.length - 1]).toBe('2030-02-03');
    expect(month.days).toHaveLength(35);
    expect(periodOf('month', '2030-03-10', ZONE).days).toHaveLength(35);
    expect(periodOf('month', '2027-02-10', ZONE).days).toHaveLength(28);
  });

  it('keeps local midnights across a clock change', () => {
    const week = periodOf('week', '2030-03-31', ZONE);
    expect(week.from).toEqual(new Date('2030-03-24T23:00:00Z'));
    expect(week.to).toEqual(new Date('2030-03-31T22:00:00Z'));
  });

  it('moves by a day, a week, or to the first of the next month', () => {
    expect(shiftDate('day', '2030-01-31', 1)).toBe('2030-02-01');
    expect(shiftDate('week', '2030-01-03', -1)).toBe('2029-12-27');
    expect(shiftDate('month', '2030-01-31', 1)).toBe('2030-02-01');
    expect(shiftDate('month', '2030-01-31', -1)).toBe('2029-12-01');
    expect(weekdayOf('2030-01-20')).toBe(6);
  });

  it('places bookings on the days they overlap, within a window of whole hours around them', () => {
    const overnight = booking(1, '2030-01-15T21:00:00Z', '2030-01-16T01:00:00Z');
    expect(bookingsOnDay([overnight], '2030-01-15', ZONE)).toHaveLength(1);
    expect(bookingsOnDay([overnight], '2030-01-16', ZONE)).toHaveLength(1);
    expect(bookingsOnDay([overnight], '2030-01-17', ZONE)).toHaveLength(0);
    expect(hourWindowOf([], ['2030-01-15'], ZONE)).toEqual({ first: 7, last: 20 });
    expect(hourWindowOf([overnight], ['2030-01-15', '2030-01-16'], ZONE)).toEqual({ first: 0, last: 24 });
    const morning = booking(2, '2030-01-15T08:00:00Z', '2030-01-15T09:00:00Z'); // 9–10 in Berlin
    expect(placeOnDay(morning, '2030-01-15', { first: 8, last: 12 }, ZONE)).toEqual({ offset: 25, size: 25 });
  });

  it('sits under its hour label on the days the clocks change', () => {
    // 2030-03-31: 02:00 becomes 03:00 in Berlin; 09:00–10:00 local is 07:00–08:00 UTC.
    const spring = booking(1, '2030-03-31T07:00:00Z', '2030-03-31T08:00:00Z');
    expect(placeOnDay(spring, '2030-03-31', { first: 8, last: 12 }, ZONE)).toEqual({ offset: 25, size: 25 });
    expect(hourWindowOf([spring], ['2030-03-31'], ZONE)).toEqual({ first: 7, last: 20 });
    // 2030-10-27: 03:00 becomes 02:00; 10:00–11:00 local is 09:00–10:00 UTC.
    const autumn = booking(2, '2030-10-27T09:00:00Z', '2030-10-27T10:00:00Z');
    expect(placeOnDay(autumn, '2030-10-27', { first: 8, last: 12 }, ZONE)).toEqual({ offset: 50, size: 25 });
    const late = booking(3, '2030-10-27T21:00:00Z', '2030-10-27T22:30:00Z'); // 22:00–23:30 local
    expect(hourWindowOf([late], ['2030-10-27'], ZONE)).toEqual({ first: 7, last: 24 });
  });

  it('puts overlapping bookings on separate lanes and lets separate groups use the full width', () => {
    const lanes = laneLayout([
      booking(1, '2030-01-15T08:00:00Z', '2030-01-15T10:00:00Z'),
      booking(2, '2030-01-15T09:00:00Z', '2030-01-15T11:00:00Z'),
      booking(3, '2030-01-15T10:00:00Z', '2030-01-15T12:00:00Z'),
      booking(4, '2030-01-15T13:00:00Z', '2030-01-15T14:00:00Z'),
    ]);
    expect(lanes.get(1)).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get(2)).toEqual({ lane: 1, lanes: 2 });
    expect(lanes.get(3)).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get(4)).toEqual({ lane: 0, lanes: 1 });
  });
});
