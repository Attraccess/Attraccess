import '@testing-library/jest-dom/vitest';
import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, renderWithProviders, reservationFixture } from '../test-utils';
import { useReservationsSection } from './useReservationsSection';

const availability = (extra: Record<string, unknown> = {}) => ({
  resourceId: 3,
  enabled: true,
  timezone: 'Europe/Berlin',
  reservations: [],
  maintenance: [],
  ...extra,
});

/** Times are given in Europe/Berlin (UTC+1 in January). */
const booking = (day: number, from: number, to: number, mine = false) =>
  reservationFixture({
    id: day * 100 + from,
    mine,
    startTime: new Date(Date.UTC(2030, 0, day, from - 1)).toISOString(),
    endTime: new Date(Date.UTC(2030, 0, day, to - 1)).toISOString(),
  });

let state: ResourceSectionState;
function Probe() {
  state = useReservationsSection(3);
  return <span>{state.isLoading ? 'loading' : 'ready'}</span>;
}

async function section(response: unknown): Promise<ResourceSectionState> {
  mockFetch({ 'GET /resources/3/availability': response });
  renderWithProviders(<Probe />);
  await screen.findByText('ready');
  return state;
}

// A Tuesday, 10:00 in Europe/Berlin.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2030-01-15T09:00:00.000Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useReservationsSection', () => {
  it('is loading until the first answer', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    renderWithProviders(<Probe />);
    expect(state).toEqual({ isLoading: true });
  });

  it('is empty for a resource without reservations', async () => {
    expect(await section(availability({ enabled: false }))).toEqual({ isEmpty: true });
  });

  it('stays visible when the first load fails, so Retry can be reached', async () => {
    mockFetch({ 'GET /resources/3/availability': () => ({ status: 500, body: {} }) });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(state.summary?.value).toBe('Reservations could not be loaded'));
    expect(state.isLoading).toBeFalsy();
    expect(state.isEmpty).toBeFalsy();
  });

  it('says there are no bookings and offers no header fact', async () => {
    const result = await section(availability());
    expect(result.summary).toEqual({ value: 'No bookings', hint: '0 bookings this week' });
    expect(result.fact).toBeUndefined();
  });

  it("names today's next booking in the plugin timezone and ignores finished ones", async () => {
    const result = await section(availability({ reservations: [booking(15, 14, 15), booking(15, 8, 9)] }));
    expect(result.summary?.value).toMatch(/^Next: today (14:00|02:00 PM)$/);
    expect(result.summary?.hint).toBe('1 booking this week');
    expect(result.fact).toMatchObject({ label: 'Next booking' });
    expect(result.fact?.value).toMatch(/^(14:00|02:00 PM)$/);
  });

  it("marks the viewer's own booking and names the weekday on another day", async () => {
    const result = await section(availability({ reservations: [booking(17, 14, 15, true), booking(18, 9, 10)] }));
    expect(result.summary?.value).toMatch(/^You: Thu (14:00|02:00 PM)$/);
    expect(result.summary?.hint).toBe('2 bookings this week');
    expect(result.fact?.value).toMatch(/^Thu /);
  });

  it('shows how long a running booking lasts and the following one as the header fact', async () => {
    const result = await section(availability({ reservations: [booking(15, 9, 11), booking(15, 14, 15, true)] }));
    expect(result.summary?.value).toMatch(/^Booked until today (11:00|11:00 AM)$/);
    expect(result.fact?.value).toMatch(/^(14:00|02:00 PM)$/);
  });

  it("prefers the viewer's own running booking on a shared resource", async () => {
    const result = await section(availability({ reservations: [booking(15, 9, 11), booking(15, 9, 12, true)] }));
    expect(result.summary?.value).toMatch(/^You: until today (12:00|12:00 PM)$/);
  });
});
