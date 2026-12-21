import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserTimeZone } from '../lib/time';
import { berlin, bookingRoutes, mockFetch, renderWithProviders, reservationFixture } from '../test-utils';
import { KeepFreeWatcher } from './KeepFreeWatcher';
import { ReservationsCard } from './ReservationsCard';
import { useReservationsSection } from './useReservationsSection';

const rules = {
  approvalRequired: false,
  timeStepMinutes: 15,
  minDurationMinutes: 15,
  maxDurationMinutes: 240,
  maxAdvanceDays: 30,
  minLeadMinutes: 0,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  maxActiveBookingsPerUser: 3,
  whoCanBook: 'can-start',
  checkInEnabled: true,
  checkInGraceMinutes: 15,
  earlyCheckInMinutes: 15,
  bookableHours: {},
};

const availability = (extra: Record<string, unknown> = {}) => ({
  resourceId: 3,
  enabled: true,
  timezone: 'Europe/Berlin',
  isManager: false,
  canBook: { allowed: true, reason: null },
  rules,
  reservations: [],
  maintenance: [],
  ...extra,
});

vi.setConfig({ testTimeout: 30_000 });

// A Tuesday, 10:00 in Europe/Berlin: the now-relative bookings below stay inside one day and one
// week whatever the wall clock says. Only Date is faked; it keeps running from there.
const NOW = new Date('2030-01-15T09:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ReservationsCard', () => {
  it('renders nothing while reservations are disabled for the resource', async () => {
    const calls = mockFetch({
      'GET /resources/3/availability': availability({ enabled: false }),
      'GET /resources/3/pending-decision': null,
    });
    const { container } = renderWithProviders(<ReservationsCard resourceId={3} />);
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/availability'))).toBe(true));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('renders nothing, not even a spinner, while the first answer is pending', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    const { container } = renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists only the next three entries and opens the week in a drawer', async () => {
    const user = userEvent.setup();
    const hour = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
    mockFetch({
      'GET /resources/3/availability': availability({
        reservations: [1, 2, 3, 4].map((n) =>
          reservationFixture({ id: n, mine: false, userName: null, startTime: hour(n), endTime: hour(n + 0.5) }),
        ),
      }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const next = await screen.findByRole('heading', { name: 'Next on this machine' });
    expect(within(next.parentElement as HTMLElement).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('dialog', { name: 'Week' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show week' }));
    expect(await screen.findByRole('dialog', { name: 'Week' })).toBeInTheDocument();
  });

  it('keeps the Day/Week switch and the timeline in the drawer, not in the section', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/availability': availability(), 'GET /resources/3/pending-decision': null });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await screen.findByRole('heading', { name: 'Next on this machine' });
    expect(screen.queryByRole('radiogroup', { name: 'View' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-cy="reservations-week"]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show week' }));
    const drawer = await screen.findByRole('dialog', { name: 'Week' });
    expect(within(drawer).getByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
  });

  it('marks a pending booking in "Next on this machine"', async () => {
    const hour = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
    mockFetch({
      'GET /resources/3/availability': availability({
        reservations: [
          reservationFixture({ id: 1, mine: false, startTime: hour(1), endTime: hour(2) }),
          reservationFixture({ id: 2, mine: false, status: 'pending', startTime: hour(3), endTime: hour(4) }),
        ],
      }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const next = await screen.findByRole('heading', { name: 'Next on this machine' });
    const [confirmed, pending] = within(next.parentElement as HTMLElement).getAllByRole('listitem');
    expect(confirmed).not.toHaveTextContent('Waiting for approval');
    expect(pending).toHaveTextContent('Waiting for approval');
  });

  it('names the timezone in the section only when it is not the browser one', async () => {
    const local = browserTimeZone();
    const other = local === 'Pacific/Chatham' ? 'Asia/Kathmandu' : 'Pacific/Chatham';
    mockFetch({ 'GET /resources/3/availability': availability({ timezone: local }) });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await screen.findByRole('heading', { name: 'Next on this machine' });
    expect(screen.queryByText(/^Times in /)).not.toBeInTheDocument();
    cleanup();

    mockFetch({ 'GET /resources/3/availability': availability({ timezone: other }) });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText(`Times in ${other}`)).toBeInTheDocument();
  });

  it('opens the booking dialog from the Reserve button of the week drawer', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/availability': availability(),
      'GET /resources/3/pending-decision': null,
      'GET /api/resources/3': { id: 3, name: 'Laser' },
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Show week' }));
    const drawer = await screen.findByRole('dialog', { name: 'Week' });
    await user.click(within(drawer).getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByRole('heading', { name: 'Reserve Laser' })).toBeInTheDocument();
    // What the dialog offers first (a day or a time) is the booking dialog's own business: it is open.
    await waitFor(() => expect(document.querySelector('[data-cy="reservations-booking-submit"]')).not.toBeNull());
    expect(calls.some((call) => call.path.startsWith('/resources/3/booking/'))).toBe(true);
  });

  it('lists the same week as the section summary and the keep-or-free question, from one shared request', async () => {
    const calls = mockFetch({
      'GET /resources/3/availability': availability(),
      'GET /resources/3/pending-decision': null,
      'GET /mine': [],
    });
    function Page() {
      useReservationsSection(3);
      return (
        <>
          <KeepFreeWatcher resourceId={3} />
          <ReservationsCard resourceId={3} />
        </>
      );
    }
    renderWithProviders(<Page />);
    expect(await screen.findByRole('heading', { name: 'Next on this machine' })).toBeInTheDocument();
    // One range per timezone: a browser in another zone asks again once the plugin zone is known.
    const ranges = calls
      .filter((call) => call.path === '/resources/3/availability')
      .map(({ query }) => [query.from, query.to]);
    expect(new Set(ranges.map((range) => range.join())).size).toBe(ranges.length);
    for (const [from, to] of ranges) {
      expect(new Date(to).getTime() - new Date(from).getTime()).toBe(7 * 24 * 3_600_000);
    }
  });

  it('gives the focus back to "Show week" when the drawer closes', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/availability': availability(), 'GET /resources/3/pending-decision': null });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const showWeek = await screen.findByRole('button', { name: 'Show week' });
    await user.click(showWeek);
    const drawer = await screen.findByRole('dialog', { name: 'Week' });
    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Week' })).not.toBeInTheDocument());
    await waitFor(() => expect(showWeek).toHaveFocus());
  });

  it('names the day of an open-ended maintenance like the day of every other entry', async () => {
    mockFetch({
      'GET /resources/3/availability': availability({
        maintenance: [{ startTime: '2030-01-15T08:00:00.000Z', endTime: null }],
      }),
      'GET /resources/3/pending-decision': null,
      'GET /mine': [],
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const next = await screen.findByRole('heading', { name: 'Next on this machine' });
    expect(within(next.parentElement as HTMLElement).getByText(/^Tue, Jan 15.*open end$/)).toBeInTheDocument();
  });

  it('says so when nothing is booked this week', async () => {
    mockFetch({ 'GET /resources/3/availability': availability(), 'GET /resources/3/pending-decision': null });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText('Nothing booked this week')).toBeInTheDocument();
  });

  it('shows an error with Retry instead of vanishing when loading fails', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockFetch({
      'GET /resources/3/availability': () =>
        failing ? { status: 500, body: { message: 'boom' } } : { body: availability() },
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText('Reservations could not be loaded')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Reserve' })).toBeInTheDocument();
  });

  it('shows a running booking as the current one, whatever range is visible', async () => {
    const start = new Date(Date.now() - 1_800_000).toISOString();
    const end = new Date(Date.now() + 1_800_000).toISOString();
    mockFetch({
      'GET /resources/3/availability': availability(),
      'GET /resources/3/pending-decision': null,
      'GET /mine': [
        reservationFixture({ id: 8, resourceId: 99, startTime: start, endTime: end }),
        reservationFixture({ id: 9, resourceId: 3, startTime: start, endTime: end }),
      ],
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText('Current booking')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-cy^="reservations-own-booking-"]')).toHaveLength(1);
  });

  it('lists every own booking of the resource with its actions, nearest first', async () => {
    const user = userEvent.setup();
    const running = { startTime: berlin(9), endTime: berlin(11), endOnly: true, canEndEarly: true, canCancel: false };
    const change = { id: 4, requestedAt: null, startTime: berlin(9, 18), endTime: berlin(10, 18) };
    const calls = mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/availability': availability(),
      'GET /mine': [
        reservationFixture({ id: 7, ...running }),
        reservationFixture({
          id: 8,
          startTime: berlin(9, 17),
          endTime: berlin(10, 17),
          change,
          canWithdrawChange: true,
        }),
      ],
      'POST /7/end-early': reservationFixture(),
      'POST /8/change/withdraw': reservationFixture(),
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const list = await screen.findByRole('list', { name: 'Your bookings' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(first).toHaveTextContent('Current booking');
    expect(within(first).getByRole('button', { name: 'Change end time' })).toBeInTheDocument();
    expect(second).not.toHaveTextContent('Current booking');
    expect(second).toHaveTextContent('New time:');
    expect(within(second).getByRole('button', { name: 'Change time' })).toBeInTheDocument();

    await user.click(within(first).getByRole('button', { name: 'End now and free the rest' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('End this booking now?');
    await user.click(screen.getByRole('button', { name: 'End now' }));
    await waitFor(() => expect(calls.some((call) => call.path === '/7/end-early')).toBe(true));
    // The server refuses it if the booking was changed since it was shown.
    expect(calls.find((call) => call.path === '/7/end-early')?.body).toEqual({ changeCount: 0 });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    await user.click(within(list).getByRole('button', { name: 'Withdraw change' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Withdraw change' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/8/change/withdraw')?.body).toEqual({ changeId: 4 }),
    );
  });

  it('asks "Are you still coming?" above the own bookings of this resource only, and confirms without a dialog', async () => {
    const user = userEvent.setup();
    let kept = false;
    const calls = mockFetch({
      'GET /resources/3/availability': availability(),
      'GET /mine': () => ({
        body: [
          reservationFixture({ id: 7, startTime: berlin(14), endTime: berlin(15), awaitsConfirmation: !kept }),
          reservationFixture({ id: 9, resourceId: 4, resourceName: 'Lathe', awaitsConfirmation: true }),
        ],
      }),
      'POST /7/keep': () => {
        kept = true;
        return { body: reservationFixture() };
      },
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    const prompt = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-cy="reservations-confirm-prompt-7"]');
      if (!found) throw new Error('no prompt');
      return found;
    });
    expect(prompt).toHaveTextContent('Your booking of Laser starts today at 02:00 PM.');
    expect(prompt).toHaveTextContent('If you do not answer, the booking stays.');
    expect(document.querySelector('[data-cy="reservations-confirm-prompt-9"]')).toBeNull();
    const list = screen.getByRole('list', { name: 'Your bookings' });
    expect(prompt.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(list).queryByRole('button', { name: /keep|coming/i })).not.toBeInTheDocument();

    await user.click(within(prompt).getByRole('button', { name: "Yes, I'm coming" }));
    const done = await screen.findByRole('alertdialog');
    expect(done).toHaveTextContent('See you then');
    expect(done).toHaveTextContent(/Your booking .* stays\./);
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual(['/7/keep']);
    expect(document.querySelector('[data-cy="reservations-confirm-prompt-7"]')).toBeNull();
  });

  it('shows the localized error when confirming fails, and keeps the question', async () => {
    const user = userEvent.setup();
    mockFetch({
      'GET /resources/3/availability': availability(),
      'GET /mine': [
        reservationFixture({ startTime: berlin(9, 17), endTime: berlin(10, 17), awaitsConfirmation: true }),
      ],
      'POST /7/keep': () => ({ status: 409, body: { code: 'NOT_ACTIVE', message: 'x' } }),
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: "Yes, I'm coming" }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('This booking is not active.');
    expect(document.querySelector('[data-cy="reservations-confirm-prompt-7"]')).not.toBeNull();
  });

  it('asks before cancelling, with the safe answer first', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/availability': availability(),
      'GET /mine': [reservationFixture({ startTime: berlin(9, 17), endTime: berlin(10, 17) })],
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Cancel booking' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent("The time becomes free for everyone right away. This can't be undone.");
    const [keep, cancel] = within(dialog).getAllByRole('button');
    expect(keep).toHaveTextContent('Keep booking');
    expect(cancel).toHaveTextContent('Cancel booking');
    expect(cancel.className).toContain('danger');
    await user.click(keep);
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('opens the change dialog for an own booking', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/availability': availability(),
      'GET /mine': [reservationFixture({ startTime: berlin(9, 17), endTime: berlin(10, 17) })],
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Change time' }));
    expect(await screen.findByRole('dialog', { name: 'Change booking of Laser' })).toBeInTheDocument();
  });

  it('still opens the dialog at the booking limit, to make room there', async () => {
    const user = userEvent.setup();
    const canBook = { allowed: false, reason: 'USER_BOOKING_LIMIT' };
    const own = reservationFixture({ startTime: berlin(9, 17), endTime: berlin(10, 17) });
    mockFetch({
      ...bookingRoutes({ canBook, ownBookings: [own] as never }),
      'GET /resources/3/availability': availability({ canBook }),
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('You already have 1 booking')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change time' }));
    expect(await screen.findByRole('dialog', { name: 'Change booking of Laser' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('You already have 1 booking')).not.toBeInTheDocument());
  });

  it('offers the Reserve button when booking is allowed', async () => {
    mockFetch({ 'GET /resources/3/availability': availability(), 'GET /resources/3/pending-decision': null });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByRole('button', { name: 'Reserve' })).toBeInTheDocument();
  });

  it('shows the reason instead of the button when booking is not allowed', async () => {
    mockFetch({
      'GET /resources/3/availability': availability({ canBook: { allowed: false, reason: 'Managers only' } }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText('Managers only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reserve' })).not.toBeInTheDocument();
  });

  it('shows other bookings as Reserved and names only when the API sent them', async () => {
    const start = new Date(Date.now() + 3_600_000).toISOString();
    const end = new Date(Date.now() + 7_200_000).toISOString();
    mockFetch({
      'GET /resources/3/availability': availability({
        reservations: [reservationFixture({ id: 1, mine: false, userName: null, startTime: start, endTime: end })],
      }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    expect(await screen.findByText('Reserved')).toBeInTheDocument();
    expect(screen.queryByText('Ada')).not.toBeInTheDocument();
  });

  it('names the resource in the booking title and resets the form after closing', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/availability': availability(),
      'GET /resources/3/pending-decision': null,
      'GET /api/resources/3': { id: 3, name: 'Laser' },
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('Reserve Laser'));
    expect(await screen.findByText('Your booking is confirmed immediately.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('[data-mark="mostly"]')).toBeInTheDocument());
    await user.click(
      screen
        .getAllByRole('button')
        .filter((button) => button.closest('[role="gridcell"]') && !button.closest('[data-outside-month]'))
        .find((button) => button.textContent === '16') as HTMLElement,
    );
    await user.click(await screen.findByRole('radio', { name: /^06:00 PM/ }));
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Signs');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('Choose a day')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^06:00 PM/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('');
  });

  it('opens the booking form with check-in rules and the approval notice', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes({ approvalRequired: true }),
      'GET /resources/3/availability': availability({ rules: { ...rules, approvalRequired: true } }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    const dialog = await screen.findByRole('dialog');
    expect(await screen.findByText(/A manager has to approve this booking/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('15 min before the start until 15 min after it');
    expect(screen.getByRole('button', { name: /^Request/ })).toBeDisabled();
  });

  it('words the check-in window without "0 min before" when early check-in is off', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/availability': availability({ rules: { ...rules, earlyCheckInMinutes: 0 } }),
    });
    renderWithProviders(<ReservationsCard resourceId={3} />);
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('from the start until 15 min after it'));
    expect(dialog).not.toHaveTextContent('0 min before');
  });
});
