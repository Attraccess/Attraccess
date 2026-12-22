import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LAYOUT_STORAGE_KEY } from '../calendar/useCalendarParams';
import { berlin, mockFetch, reservationFixture, type Call } from '../test-utils';
import ReservationsPlugin from '../plugin';

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  window.localStorage.clear();
  // The tabs measure their list.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  // The tab indicator animates between tabs; jsdom has no Web Animations.
  Element.prototype.getAnimations ??= () => [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const WEEK = '/reservations?view=week&date=2030-01-15';

function Location() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPage(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        {/* The plugin's own route table, so the redirect of the former manage page is the real one. */}
        <Routes>
          {new ReservationsPlugin().getRoutes().map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
        </Routes>
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent ?? '';

const mine = reservationFixture({ id: 7, startTime: berlin(10), endTime: berlin(12) });
const lathe = reservationFixture({
  id: 8,
  resourceId: 4,
  resourceName: 'Lathe',
  startTime: berlin(9, 17),
  endTime: berlin(10, 17),
});
const someoneElses = reservationFixture({
  id: 9,
  mine: false,
  userName: 'Grace',
  startTime: berlin(14),
  endTime: berlin(15),
});
const pendingRequest = reservationFixture({
  id: 20,
  status: 'pending',
  mine: false,
  userName: 'Grace',
  canDecide: true,
  startTime: berlin(14, 20),
  endTime: berlin(15, 20),
});
const changeRequest = reservationFixture({
  id: 21,
  resourceId: 4,
  resourceName: 'Lathe',
  mine: false,
  userName: 'Linus',
  canDecideChange: true,
  change: { id: 5, startTime: berlin(16, 18), endTime: berlin(17, 18), requestedAt: berlin(8, 14) },
  startTime: berlin(9, 18),
  endTime: berlin(10, 18),
});

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    'GET /mine': [],
    'GET /manage/access': { isManager: false },
    'GET /ical/feeds': [],
    'GET /calendar': (call: Call) => ({
      body: { items: call.query.scope === 'all' ? [mine, someoneElses, lathe] : [mine, lathe], truncated: false },
    }),
    ...extra,
  };
}

describe('ReservationsPage', () => {
  it('shows a member their week, a row per resource, with every booking opening its page', async () => {
    const calls = mockFetch(routes());
    renderPage(WEEK);
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-calendar-rows"]')).not.toBeNull());
    expect(screen.getByText('Times in Europe/Berlin')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="reservations-calendar-row-3"]')).toHaveTextContent('Laser');
    expect(document.querySelector('[data-cy="reservations-calendar-row-4"]')).toHaveTextContent('Lathe');
    expect(document.querySelector('[data-cy="reservations-calendar-booking-7"]')).toHaveAttribute(
      'href',
      '/reservations/7',
    );
    const calendar = calls.find((call) => call.path === '/calendar');
    expect(calendar?.query).toEqual({
      scope: 'mine',
      from: '2030-01-13T23:00:00.000Z',
      to: '2030-01-20T23:00:00.000Z',
    });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(document.querySelector('[data-cy="reservations-calendar-scope"]')).toBeNull();
    expect(calls.some((call) => call.path === '/manage/awaiting-decision')).toBe(false);
  });

  it('moves by period and opens a day from the month', async () => {
    const user = userEvent.setup();
    mockFetch(
      routes({
        'GET /calendar': {
          items: [1, 2, 3, 4].map((n) =>
            reservationFixture({ id: n, startTime: berlin(8 + n), endTime: berlin(9 + n) }),
          ),
          truncated: false,
        },
      }),
    );
    renderPage('/reservations?view=month&date=2030-01-15');
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-calendar-month"]')).not.toBeNull());
    // HeroUI's link is `w-fit`: without a cap a long chip overflows its day cell into the next day.
    const chip = document.querySelector('[data-cy="reservations-calendar-booking-1"]');
    expect(chip).toHaveClass('rv:max-w-full');
    // Truncated chips still tell everything on hover.
    expect(chip?.querySelector('[title]')).toHaveAttribute('title', chip?.getAttribute('aria-label'));
    await user.click(screen.getByRole('button', { name: '+1 more' }));
    await waitFor(() => expect(location()).toContain('view=day'));
    expect(location()).toContain('date=2030-01-15');
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await waitFor(() => expect(location()).toContain('date=2030-01-16'));
  });

  it('remembers the last chosen layout as the default', async () => {
    const user = userEvent.setup();
    mockFetch(routes());
    renderPage(WEEK);
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-calendar-rows"]')).not.toBeNull());
    await user.click(screen.getByRole('radio', { name: 'One calendar' }));
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-calendar-grid"]')).not.toBeNull());
    expect(window.localStorage.getItem(LAYOUT_STORAGE_KEY)).toBe('single');
    cleanup();
    renderPage(WEEK);
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-calendar-grid"]')).not.toBeNull());
  });

  it('asks "Are you still coming?" above the calendar', async () => {
    mockFetch(routes({ 'GET /mine': [reservationFixture({ id: 7, awaitsConfirmation: true })] }));
    renderPage(WEEK);
    expect(await screen.findByText('Are you still coming?')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-cy^="reservations-confirm-prompt-"]')).toHaveLength(1);
  });

  it('keeps the question off the approvals tab', async () => {
    mockFetch(
      routes({
        'GET /mine': [reservationFixture({ id: 7, awaitsConfirmation: true })],
        'GET /manage/access': { isManager: true },
        'GET /manage/awaiting-decision': [pendingRequest],
      }),
    );
    renderPage('/reservations/approvals');
    await screen.findByRole('grid', { name: 'To approve' });
    expect(screen.queryByText('Are you still coming?')).not.toBeInTheDocument();
  });

  it('says so when the period has no bookings, in every layout and in the month', async () => {
    mockFetch(routes({ 'GET /calendar': { items: [], truncated: false } }));
    renderPage(`${WEEK}&layout=single`);
    expect(await screen.findByText('No bookings in this period.')).toBeInTheDocument();
    cleanup();
    mockFetch(routes({ 'GET /calendar': { items: [], truncated: false } }));
    renderPage('/reservations?view=month&date=2030-01-15');
    expect(await screen.findByText('No bookings in this period.')).toBeInTheDocument();
  });

  it('shows today for a date that does not exist instead of breaking', async () => {
    const calls = mockFetch(routes());
    renderPage('/reservations?view=day&date=2026-13-05');
    await waitFor(() => expect(calls.some((call) => call.path === '/calendar')).toBe(true));
    const from = String(calls.find((call) => call.path === '/calendar')?.query.from);
    expect(Number.isNaN(Date.parse(from))).toBe(false);
    expect(document.querySelector('[data-cy="reservations-calendar"]')).not.toBeNull();
  });

  it('gives managers every managed booking, the approvals tab and a notice that leads there', async () => {
    const user = userEvent.setup();
    const calls = mockFetch(
      routes({
        'GET /manage/access': { isManager: true },
        'GET /manage/awaiting-decision': [pendingRequest, changeRequest],
      }),
    );
    renderPage(WEEK);
    expect(await screen.findByText('2 requests wait for your approval')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'To approve (2)' })).toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: 'All' }));
    await waitFor(() =>
      expect(calls.some((call) => call.path === '/calendar' && call.query.scope === 'all')).toBe(true),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-cy="reservations-calendar-booking-9"]')).toHaveTextContent('Grace'),
    );
    await user.click(screen.getByRole('button', { name: 'Open approvals' }));
    await waitFor(() => expect(location()).toBe('/reservations/approvals'));
    expect(await screen.findByRole('grid', { name: 'To approve' })).toBeInTheDocument();
  });

  it('lists requests with their decisions and sends a rejection with its reason', async () => {
    const user = userEvent.setup();
    const calls = mockFetch(
      routes({
        'GET /manage/access': { isManager: true },
        'GET /manage/awaiting-decision': [pendingRequest, changeRequest],
        'POST /21/change/reject': reservationFixture({ id: 21 }),
      }),
    );
    renderPage('/reservations/manage');
    await waitFor(() => expect(location()).toBe('/reservations/approvals'));
    const table = await screen.findByRole('grid', { name: 'To approve' });
    // Earliest first: the requested new time (18 Jan) before the new booking (20 Jan).
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Lathe');
    expect(rows[0]).toHaveTextContent('New time');
    expect(rows[1]).toHaveTextContent('Laser');
    // The request column names what is asked, in the words of its filter (every row waits for a decision).
    expect(rows[1]).toHaveTextContent('New booking');
    expect(rows[1]).not.toHaveTextContent('Waiting for approval');
    await user.click(within(rows[0]).getByRole('button', { name: /Actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reject new time' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason (optional)' }), 'Course that day');
    await user.click(within(dialog).getByRole('button', { name: 'Reject new time' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(calls.find((call) => call.method === 'POST')).toMatchObject({
      path: '/21/change/reject',
      body: { reason: 'Course that day' },
    });
  });

  it('sends someone who manages nothing from the approvals to their calendar', async () => {
    mockFetch(
      routes({
        'GET /manage/awaiting-decision': () => ({ status: 403, body: { code: 'FORBIDDEN', message: 'no' } }),
      }),
    );
    renderPage('/reservations/manage');
    await waitFor(() => expect(location()).toBe('/reservations'));
  });
});
