import { describe, expect, it } from 'vitest';
import { berlin, bookingDayFixture } from '../test-utils';
import { allowedDurations, chosenStart, isInside, startNear, startOptions, wantedAt } from './bookingTime';

const ZONE = 'Europe/Berlin';

describe('allowedDurations', () => {
  it('lists every step between the limits', () => {
    const limits = { minDurationMinutes: 30, maxDurationMinutes: 120, timeStepMinutes: 30 };
    expect(allowedDurations(limits)).toEqual([30, 60, 90, 120]);
  });

  it('starts at the first full step', () => {
    const limits = { minDurationMinutes: 20, maxDurationMinutes: 50, timeStepMinutes: 15 };
    expect(allowedDurations(limits)).toEqual([30, 45]);
  });
});

describe('chosenStart', () => {
  const day = bookingDayFixture({ date: '2030-01-15', durationMinutes: '60', near: '09:00' });

  it('prefers the exact start while it is free', () => {
    expect(chosenStart(day, { date: day.date, startTime: berlin(15) })).toBe(berlin(15));
  });

  it("falls back to the server's nearest start", () => {
    expect(chosenStart(day, { date: day.date, startTime: berlin(10) })).toBe(berlin(9));
    expect(chosenStart(undefined, { date: day.date })).toBeNull();
  });

  it('snaps a click to the booking whose middle is closest', () => {
    expect(startNear(day, new Date(berlin(12, 15, 40)).getTime())).toBe(berlin(12));
    expect(startNear({ ...day, starts: [] }, 0)).toBeNull();
  });
});

describe('around a clock change', () => {
  // 27 October 2030: 03:00 becomes 02:00 in Berlin, so 02:30 exists twice.
  const first = '2030-10-27T00:30:00.000Z';
  const second = '2030-10-27T01:30:00.000Z';

  it('tells the two passes of the repeated hour apart', () => {
    const labels = startOptions(['2030-10-26T23:30:00.000Z', first, second], ZONE, 'en-GB').map(({ label }) => label);
    expect(labels[0]).toBe('01:30');
    expect(labels[1]).toMatch(/^02:30 \S+/);
    expect(labels[2]).toMatch(/^02:30 \S+/);
    expect(labels[1]).not.toBe(labels[2]);
  });

  it('remembers which of the two was chosen', () => {
    expect(wantedAt(second, ZONE)).toEqual({ date: '2030-10-27', near: '02:30', startTime: second });
  });
});

it('treats a change inside the booking as giving time back', () => {
  const booking = { startTime: berlin(10), endTime: berlin(12) };
  expect(isInside({ startTime: berlin(10), endTime: berlin(11) }, booking)).toBe(true);
  expect(isInside({ startTime: berlin(11), endTime: berlin(13) }, booking)).toBe(false);
});
