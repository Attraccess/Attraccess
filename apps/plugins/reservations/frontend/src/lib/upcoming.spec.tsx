import { describe, expect, it } from 'vitest';
import { upcomingOf } from './upcoming';
import type { Availability } from './types';

const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour)).toISOString();
const booking = (id: number, from: number, to: number, status = 'confirmed') => ({
  id,
  status,
  startTime: at(from),
  endTime: at(to),
});
const make = (reservations: unknown[], maintenance: unknown[] = []) =>
  ({ reservations, maintenance }) as unknown as Availability;
const NOW = Date.UTC(2030, 0, 15, 10);

describe('upcomingOf', () => {
  it('merges bookings and maintenance by start and keeps the first few', () => {
    const entries = upcomingOf(
      make([booking(2, 14, 15), booking(1, 11, 12)], [{ startTime: at(12), endTime: at(13) }]),
      NOW,
      2,
    );
    expect(entries.map((entry) => entry.key)).toEqual(['r1', 'm0']);
  });

  it('keeps a running entry and drops finished, cancelled and declined ones', () => {
    const entries = upcomingOf(
      make([booking(1, 9, 11), booking(2, 8, 9), booking(3, 12, 13, 'cancelled'), booking(4, 12, 13, 'declined')]),
      NOW,
      5,
    );
    expect(entries.map((entry) => entry.key)).toEqual(['r1']);
  });

  it('keeps open-ended maintenance', () => {
    const entries = upcomingOf(make([], [{ startTime: at(8), endTime: null }]), NOW, 3);
    expect(entries).toHaveLength(1);
    expect(entries[0].end).toBeNull();
  });
});
