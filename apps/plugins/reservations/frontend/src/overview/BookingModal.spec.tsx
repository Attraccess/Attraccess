import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Availability } from '../lib/types';
import {
  berlin,
  bookingDayFixture,
  bookingOptionsFixture,
  bookingRoutes,
  mockFetch,
  openSelect,
  renderWithProviders,
  reservationFixture,
  type Call,
} from '../test-utils';
import { BookingModal } from './BookingModal';

const availability: Availability = {
  resourceId: 3,
  enabled: true,
  timezone: 'Europe/Berlin',
  isManager: false,
  canBook: { allowed: true, reason: null },
  rules: {
    approvalRequired: false,
    timeStepMinutes: 30,
    minDurationMinutes: 30,
    maxDurationMinutes: 240,
    maxAdvanceDays: 64,
    minLeadMinutes: 0,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    maxActiveBookingsPerUser: 2,
    whoCanBook: 'can-start',
    checkInEnabled: true,
    checkInGraceMinutes: 15,
    earlyCheckInMinutes: 15,
    bookableHours: {},
  },
  reservations: [],
  maintenance: [],
  slots: 1,
};

vi.setConfig({ testTimeout: 30_000 });

// Tuesday, 15 January 2030, 10:00 in Europe/Berlin. Only Date is faked; it keeps running from there.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date(berlin(10)));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(shown: Availability = availability) {
  const handlers = { onOpenChange: vi.fn(), onBooked: vi.fn(), onAction: vi.fn(), onChange: vi.fn() };
  renderWithProviders(<BookingModal resourceId={3} resourceName="Laser" availability={shown} isOpen {...handlers} />);
  return handlers;
}

const posted = (calls: Call[]) => calls.filter((call) => call.method === 'POST').map((call) => call.body);
const byCy = (name: string) => document.querySelector<HTMLElement>(`[data-cy="${name}"]`);
const submit = () => byCy('reservations-booking-submit') as HTMLElement;
const otherTime = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Other time' }));
  await waitFor(() => expect(byCy('reservations-booking-start')).toBeInTheDocument());
};

describe('BookingModal', () => {
  it('books the preselected suggestion with one press', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
    const { onBooked, onOpenChange } = mount();
    const when = await screen.findByRole('radiogroup', { name: 'When?' });
    const times = within(when).getAllByRole('radio');
    expect(times).toHaveLength(4);
    expect(times[0]).toBeChecked();
    expect(times[0]).toHaveAccessibleName(/^Next free 11:00/);
    expect(times[1]).toHaveAccessibleName(/^Later today 06:00 PM/);
    expect(times[2]).toHaveAccessibleName(/^Tomorrow, Wed.* 08:00/);
    await user.click(screen.getByRole('button', { name: /^Reserve 11:00/ }));
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    expect(posted(calls)).toEqual([{ resourceId: 3, startTime: berlin(11), durationMinutes: 60 }]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('books another suggestion with a note', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
    mount();
    await user.click(await screen.findByRole('radio', { name: /^Later today/ }));
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Signs');
    await user.click(submit());
    await waitFor(() => expect(posted(calls)).toHaveLength(1));
    expect(posted(calls)[0]).toMatchObject({ startTime: berlin(18), note: 'Signs' });
  });

  it('asks the server for new suggestions when the duration changes, also one without a button', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/booking/options': ({ query }: Call) => ({
        body: bookingOptionsFixture(
          query.durationMinutes
            ? {
                durationMinutes: Number(query.durationMinutes),
                suggestions: [{ kind: 'later', startTime: berlin(9, 18), endTime: berlin(11, 18) }],
              }
            : {},
        ),
      }),
      'POST /': reservationFixture(),
    });
    mount();
    const presets = await screen.findByRole('radiogroup', { name: 'How long?' });
    expect(within(presets).getAllByRole('radio')).toHaveLength(3);
    await user.click(within(presets).getByRole('radio', { name: '2 hr' }));
    await waitFor(() => expect(screen.getAllByRole('radio', { name: /09:00/ })).toHaveLength(1));

    const durations = await openSelect(user, 'reservations-booking-duration');
    expect(durations).toHaveLength(8);
    await user.click(screen.getByRole('option', { name: '3 hr 30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    await waitFor(() => expect(posted(calls)).toEqual([expect.objectContaining({ durationMinutes: 210 })]));
  });

  it('says so when nothing is free in the whole period', async () => {
    mockFetch(bookingRoutes({ suggestions: [] }));
    mount();
    expect(await screen.findByText(/Nothing is free for 1 hr until/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it('offers to retry when the free times cannot be loaded', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/booking/options': () =>
        failing ? { status: 500, body: {} } : { body: bookingOptionsFixture() },
    });
    mount();
    expect(await screen.findByText('Free times could not be loaded')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('radiogroup', { name: 'When?' })).toBeInTheDocument();
  });

  it('asks for approval where a manager has to approve', async () => {
    mockFetch(bookingRoutes({ approvalRequired: true }));
    mount();
    expect(await screen.findByRole('button', { name: /^Request 11:00/ })).toBeEnabled();
    expect(screen.getByText(/A manager has to approve this booking/)).toBeInTheDocument();
  });

  describe('other time', () => {
    it('starts near the suggestion and offers every free start in a list', async () => {
      const user = userEvent.setup();
      const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
      mount();
      await otherTime(user);
      expect(screen.getByRole('button', { name: /^Today, Tue/ })).toBeInTheDocument();
      // 11:00 is not a free start of this day: the server answers with the closest one.
      expect(await screen.findByRole('button', { name: /^Reserve 12:00/ })).toBeEnabled();
      expect(await openSelect(user, 'reservations-booking-start')).toHaveLength(4);
      await user.click(screen.getByRole('option', { name: /^09:00/ }));
      await user.click(await screen.findByRole('button', { name: /^Reserve 09:00/ }));
      await waitFor(() => expect(posted(calls)).toEqual([expect.objectContaining({ startTime: berlin(9) })]));
    });

    it('keeps the wanted start when the day changes and Today leads back', async () => {
      const user = userEvent.setup();
      const calls = mockFetch(bookingRoutes());
      mount();
      await otherTime(user);
      expect(screen.getByRole('button', { name: 'Today' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Previous open day' })).toBeDisabled();
      await openSelect(user, 'reservations-booking-start');
      await user.click(screen.getByRole('option', { name: /^09:00/ }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Next open day' })).toBeEnabled());
      await user.click(screen.getByRole('button', { name: 'Next open day' }));
      expect(await screen.findByRole('button', { name: /^Wed.*choose another day/ })).toBeInTheDocument();
      await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Wed.*09:00.*10:00/));
      const days = calls.filter((call) => call.path.endsWith('/booking/day'));
      expect(days[days.length - 1].query).toMatchObject({ date: '2030-01-16', near: '09:00', durationMinutes: '60' });
      await user.click(screen.getByRole('button', { name: 'Today' }));
      expect(await screen.findByRole('button', { name: /^Today, Tue/ })).toBeInTheDocument();
    });

    it('never submits a time of the day before while the next one loads', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes());
      mount();
      await otherTime(user);
      await waitFor(() => expect(submit()).toBeEnabled());
      const original = vi.mocked(fetch).getMockImplementation() as typeof fetch;
      vi.mocked(fetch).mockImplementation((input, init) =>
        String(input).includes('2030-01-16') ? new Promise(() => undefined) : original(input, init),
      );
      await user.click(screen.getByRole('button', { name: 'Next open day' }));
      expect(submit()).toBeDisabled();
    });

    it('keeps the keyboard focus on the arrow, on the day at the end, and on the step that opens', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes());
      mount();
      (await screen.findByRole('button', { name: 'Other time' })).focus();
      await user.keyboard('{Enter}');
      expect(byCy('reservations-booking-step')).toHaveFocus();
      const next = () => screen.getByRole('button', { name: 'Next open day' });
      await waitFor(() => expect(next()).toBeEnabled());
      next().focus();
      await user.keyboard('{Enter}');
      const shown = (name: RegExp) => screen.findByRole('button', { name });
      await shown(/^Wed.*16.*another day/);
      expect(next()).toHaveFocus();
      const previous = screen.getByRole('button', { name: 'Previous open day' });
      await waitFor(() => expect(previous).toBeEnabled());
      previous.focus();
      await user.keyboard('{Enter}');
      const today = await shown(/^Today.*another day/);
      await waitFor(() => expect(previous).toBeDisabled());
      await waitFor(() => expect(today).toHaveFocus());
      screen.getByRole('button', { name: 'Back to the suggested times' }).focus();
      await user.keyboard('{Enter}');
      expect(byCy('reservations-booking-step')).toHaveFocus();
    });

    it('describes the day for screen readers and sets the start with a click', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes());
      mount();
      await otherTime(user);
      const bar = await screen.findByRole('img', {
        name: /^Times of the day: Free 08:00.*Reserved 10:00.*Maintenance/,
      });
      bar.getBoundingClientRect = () => ({ left: 0, width: 1200 }) as DOMRect;
      // 100 px per hour from 08:00, so this is 15:12: the hour whose middle is closest starts at 15:00.
      fireEvent.click(bar, { clientX: 720 });
      expect(await screen.findByRole('button', { name: /^Reserve 03:00 PM/ })).toBeInTheDocument();
      const legend = byCy('reservations-booking-legend') as HTMLElement;
      expect(legend).toHaveTextContent('Selected');
      expect(legend).not.toHaveTextContent('Your booking');
    });

    it('shows the end day of a booking over several days', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes({ durationMinutes: 2880, maxDurationMinutes: 2880 }));
      mount();
      await otherTime(user);
      await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Tue.*12:00.*–.*Thu.*12:00/));
    });

    it('says when the day has no room and leads back to the suggestions', async () => {
      const user = userEvent.setup();
      mockFetch({
        ...bookingRoutes(),
        'GET /resources/3/booking/day': ({ query }: Call) => ({ body: bookingDayFixture(query, []) }),
      });
      mount();
      await user.click(await screen.findByRole('button', { name: 'Other time' }));
      expect(await screen.findByText(/Nothing is free on this day for 1 hr/)).toBeInTheDocument();
      expect(submit()).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Back to the suggested times' }));
      expect(await screen.findByRole('button', { name: /^Reserve 11:00/ })).toBeEnabled();
    });
  });

  describe('when the server refuses', () => {
    const refuse = (body: Record<string, unknown>) => () => ({ status: 409, body: { message: 'raw', ...body } });

    it('offers the nearest free time, selected, when somebody was faster', async () => {
      const user = userEvent.setup();
      let first = true;
      const nearestFree = { startTime: berlin(15), endTime: berlin(16) };
      const calls = mockFetch({
        ...bookingRoutes(),
        'POST /': () => {
          const answer = first ? refuse({ code: 'OVERLAP', nearestFree })() : { body: reservationFixture() };
          first = false;
          return answer;
        },
      });
      const { onBooked } = mount();
      await user.click(await screen.findByRole('button', { name: /^Reserve 11:00/ }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/11:00.* was just taken\./);
      expect(alert).toHaveTextContent(/Nearest free time: Tue.*03:00 PM/);
      expect(alert).toHaveFocus();
      await user.click(await screen.findByRole('button', { name: /^Reserve 03:00 PM/ }));
      await waitFor(() => expect(onBooked).toHaveBeenCalled());
      expect(posted(calls)[1]).toMatchObject({ startTime: berlin(15) });
    });

    it('says so when nothing else is free around it', async () => {
      const user = userEvent.setup();
      mockFetch({ ...bookingRoutes(), 'POST /': refuse({ code: 'OWN_OVERLAP', nearestFree: null }) });
      mount();
      await user.click(await screen.findByRole('button', { name: /^Reserve 11:00/ }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('You already have a booking that overlaps this time.');
      expect(alert).toHaveTextContent('Nothing else is free around it.');
    });

    it('explains any other reason in a dialog', async () => {
      const user = userEvent.setup();
      mockFetch({ ...bookingRoutes(), 'POST /': refuse({ code: 'LEAD_TIME_TOO_SHORT' }) });
      mount();
      await user.click(await screen.findByRole('button', { name: /^Reserve 11:00/ }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('Reservation failed');
      expect(dialog).toHaveTextContent('It is too late to book this slot.');
    });
  });

  it('lists the own bookings instead of times when the limit is reached', async () => {
    const user = userEvent.setup();
    const own = [reservationFixture({ id: 7 }), reservationFixture({ id: 8, startTime: berlin(9, 20) })];
    mockFetch(
      bookingRoutes({
        canBook: { allowed: false, reason: 'USER_BOOKING_LIMIT' },
        ownBookings: own as never,
      }),
    );
    const { onAction, onChange, onOpenChange } = mount();
    expect(await screen.findByText('You already have 2 bookings')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'How long?' })).not.toBeInTheDocument();
    expect(byCy('reservations-booking-submit')).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Cancel booking' })[0]);
    expect(onAction).toHaveBeenCalledWith('cancel', expect.objectContaining({ id: 7 }));
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole('button', { name: 'Change time' })[1]);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 8 }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
