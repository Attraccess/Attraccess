import { describe, expect, it } from 'vitest';
import { berlin, reservationFixture } from '../test-utils';
import { blockedSpansOf, peakConcurrency } from './occupancy';
import type { Reservation } from './types';

const at = (hour: number, minute = 0) => new Date(berlin(hour, 15, minute)).getTime();
const booking = (from: number, to: number, change: [number, number] | null = null, buffer = 0) =>
  reservationFixture({
    startTime: berlin(from),
    endTime: berlin(to),
    bufferBeforeMinutes: buffer,
    bufferAfterMinutes: buffer,
    change: change && { id: 1, requestedAt: null, startTime: berlin(change[0]), endTime: berlin(change[1]) },
  }) as Reservation;

describe('blockedSpansOf', () => {
  it('adds the buffers', () => {
    expect(blockedSpansOf(booking(10, 11, null, 30))).toEqual([{ start: at(9, 30), end: at(11, 30) }]);
  });

  it('also keeps the requested new time busy', () => {
    expect(blockedSpansOf(booking(14, 15, [10, 11]))).toEqual([
      { start: at(10), end: at(11) },
      { start: at(14), end: at(15) },
    ]);
  });

  it('takes one slot where the old and the new time overlap or touch', () => {
    expect(blockedSpansOf(booking(10, 12, [11, 13]))).toEqual([{ start: at(10), end: at(13) }]);
    expect(blockedSpansOf(booking(10, 11, [11, 12]))).toEqual([{ start: at(10), end: at(12) }]);
  });
});

describe('peakConcurrency', () => {
  const span = (start: number, end: number) => ({ start, end });

  it('counts only spans that run at the same instant', () => {
    expect(peakConcurrency([span(0, 10), span(10, 20)], 0, 20)).toBe(1);
    expect(peakConcurrency([span(0, 11), span(10, 20)], 0, 20)).toBe(2);
  });

  it('ignores what lies outside the window', () => {
    expect(peakConcurrency([span(0, 5), span(0, 20), span(30, 40)], 5, 20)).toBe(1);
  });
});
