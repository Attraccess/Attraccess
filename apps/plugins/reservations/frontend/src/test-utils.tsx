// Shared helpers for the component specs: a routed fetch mock and a query-client wrapper.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { expect, vi } from 'vitest';
import type { BookingDay, BookingMonth, BookingOptions, DayMark } from './lib/types';

export interface Call {
  method: string;
  path: string;
  /** Query parameters. */
  query: Record<string, string>;
  body: unknown;
}

type Handler = (call: Call) => { status?: number; body?: unknown } | undefined;

/** Routes `fetch` by "METHOD /path-without-query"; unknown routes answer 404. */
export function mockFetch(routes: Record<string, Handler | unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost');
      const method = (init?.method ?? 'GET').toUpperCase();
      const call: Call = {
        method,
        path: url.pathname.replace(/^\/api\/reservations/, '') || '/',
        query: Object.fromEntries(url.searchParams),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const route = routes[`${method} ${url.pathname}`] ?? routes[`${method} ${call.path}`];
      const result =
        typeof route === 'function' ? (route as Handler)(call) : route === undefined ? undefined : { body: route };
      const status = result?.status ?? (route === undefined ? 404 : 200);
      const text = result?.body === undefined ? '' : JSON.stringify(result.body);
      return { ok: status < 400, status, text: async () => text };
    }),
  );
  return calls;
}

export function renderWithProviders(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

export const reservationFixture = (extra: Record<string, unknown> = {}) => ({
  id: 7,
  resourceId: 3,
  resourceName: 'Laser',
  startTime: '2031-06-02T08:00:00.000Z',
  endTime: '2031-06-02T10:00:00.000Z',
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  status: 'confirmed',
  mine: true,
  userId: 1,
  userName: 'Ada',
  note: null,
  createdAt: null,
  endedEarlyAt: null,
  cancelledBy: null,
  cancelReason: null,
  decidedBy: null,
  decisionReason: null,
  decidedAt: null,
  checkedInAt: null,
  canCancel: true,
  canEndEarly: false,
  canKeep: true,
  awaitsConfirmation: false,
  canDecide: false,
  canChange: true,
  endOnly: false,
  changeCount: 0,
  change: null,
  canDecideChange: false,
  canWithdrawChange: false,
  ...extra,
});

/** The booking day of the specs: Tuesday, 15 January 2030, in Europe/Berlin (UTC+1). */
export const TODAY = '2030-01-15';

/** An instant on a day in Europe/Berlin in January. */
export const berlin = (hour: number, day = 15, minute = 0) =>
  new Date(Date.UTC(2030, 0, day, hour - 1, minute)).toISOString();

/** Four free times for one hour, the first one preselected. */
export const bookingOptionsFixture = (extra: Partial<BookingOptions> = {}): BookingOptions => ({
  enabled: true,
  timezone: 'Europe/Berlin',
  now: berlin(10),
  today: TODAY,
  lastDay: '2030-03-20',
  canBook: { allowed: true, reason: null },
  approvalRequired: false,
  maxActiveBookingsPerUser: 2,
  ownBookings: [],
  presetMinutes: [30, 60, 120],
  minDurationMinutes: 30,
  maxDurationMinutes: 240,
  timeStepMinutes: 30,
  durationMinutes: 60,
  suggestions: [
    { kind: 'next', startTime: berlin(11), endTime: berlin(12) },
    { kind: 'laterToday', startTime: berlin(18), endTime: berlin(19) },
    { kind: 'tomorrow', startTime: berlin(8, 16), endTime: berlin(9, 16) },
    { kind: 'later', startTime: berlin(13, 17), endTime: berlin(14, 17) },
  ],
  preselected: 0,
  maintenance: [],
  ...extra,
});

/** What the server answers: with a `date` its four free times of that day, otherwise the next free times. */
export function bookingOptionsFor(query: Record<string, string>, extra: Partial<BookingOptions> = {}): BookingOptions {
  if (!query.date) return bookingOptionsFixture(extra);
  const day = Number(query.date.slice(8));
  const minutes = Number(query.durationMinutes ?? 60);
  const at = (hour: number) => ({
    kind: 'day' as const,
    startTime: berlin(hour, day),
    endTime: berlin(hour, day, minutes),
  });
  return bookingOptionsFixture({ durationMinutes: minutes, suggestions: [at(8), at(12), at(15), at(18)], ...extra });
}

/** A day from 08:00 to 20:00 with the given free starts; `near` picks one like the server does. */
export function bookingDayFixture(
  query: Record<string, string>,
  startHours: number[] = [8, 9, 12, 15],
  extra: Partial<BookingDay> = {},
): BookingDay {
  const day = Number(query.date.slice(8));
  const wanted = Number((query.near ?? '12:00').slice(0, 2));
  const nearest = [...startHours].sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
  return {
    date: query.date,
    today: TODAY,
    lastDay: '2030-03-20',
    previousDay: day > 15 ? `2030-01-${day - 1}` : null,
    nextDay: `2030-01-${day + 1}`,
    barStart: berlin(8, day),
    barEnd: berlin(20, day),
    segments: [
      { kind: 'free', startTime: berlin(8, day), endTime: berlin(10, day) },
      { kind: 'reserved', startTime: berlin(10, day), endTime: berlin(12, day) },
      { kind: 'free', startTime: berlin(12, day), endTime: berlin(16, day) },
      { kind: 'maintenance', startTime: berlin(16, day), endTime: berlin(20, day) },
    ],
    durationMinutes: Number(query.durationMinutes),
    starts: startHours.map((hour) => berlin(hour, day)),
    startTime: nearest === undefined ? null : berlin(nearest, day),
    maintenance: [{ startTime: berlin(16, day), endTime: berlin(20, day) }],
    shorterMinutes: 30,
    longerMinutes: 90,
    longestMinutes: 240,
    ...extra,
  };
}

/** A whole month: 18 January is full, 19 January has little left, every other day from today on is mostly free. */
export function bookingMonthFixture(month: string): BookingMonth {
  const [year, number] = month.split('-').map(Number);
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const markOf = (date: string): DayMark => {
    if (date < TODAY || date > '2030-03-20' || date === '2030-01-18') return 'none';
    return date === '2030-01-19' ? 'some' : 'mostly';
  };
  const dates = Array.from({ length }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
  return { today: TODAY, lastDay: '2030-03-20', days: dates.map((date) => ({ date, mark: markOf(date) })) };
}

/** The answers the booking dialogs read, for `mockFetch`. */
export const bookingRoutes = (options: Partial<BookingOptions> = {}) => ({
  'GET /resources/3/booking/options': (call: Call) => ({ body: bookingOptionsFor(call.query, options) }),
  'GET /resources/3/booking/day': (call: Call) => ({ body: bookingDayFixture(call.query) }),
  'GET /resources/3/booking/month': (call: Call) => ({ body: bookingMonthFixture(call.query.month) }),
});

/** Opens a `SelectField` by its `data-cy` and returns the offered options. */
export async function openSelect(user: UserEvent, dataCy: string): Promise<HTMLElement[]> {
  const field = document.querySelector<HTMLElement>(`[data-cy="${dataCy}"]`);
  if (!field) throw new Error(`No field ${dataCy}`);
  await waitFor(() => expect(within(field).getByRole('button')).toBeEnabled());
  await user.click(within(field).getByRole('button'));
  return screen.findAllByRole('option');
}
