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
type User = ReturnType<typeof userEvent.setup>;
/** The button of a day in the calendar, by its number. */
const dayButton = (number: number) =>
  screen
    .getAllByRole('button')
    .filter((button) => button.closest('[role="gridcell"]') && !button.closest('[data-outside-month]'))
    .find((button) => button.textContent === String(number)) as HTMLElement;
/** Day first: nothing is suggested before a day is chosen. */
const chooseDay = async (user: User, number = 15) => {
  await waitFor(() => expect(document.querySelector('[data-mark="mostly"]')).toBeInTheDocument());
  await user.click(dayButton(number));
};
const otherTime = async (user: User, number = 15) => {
  await chooseDay(user, number);
  await user.click(await screen.findByRole('button', { name: 'Other time on this day' }));
  await waitFor(() => expect(byCy('reservations-booking-start')).toBeInTheDocument());
};

describe('BookingModal', () => {
  it('asks for the day first: no day chosen, no suggestions, nothing to book', async () => {
    const calls = mockFetch(bookingRoutes());
    mount();
    expect(await screen.findByText('Choose a day')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('[data-mark="mostly"]')).toBeInTheDocument());
    expect(screen.getByRole('radiogroup', { name: 'How long?' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /Free times/ })).not.toBeInTheDocument();
    expect(document.querySelector('[role="gridcell"][aria-selected="true"]')).not.toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(calls.filter((call) => call.path.endsWith('/booking/options')).every((call) => !call.query.date)).toBe(true);
  });

  it('suggests the free times of the chosen day and books the first one with one press', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
    const { onBooked, onOpenChange } = mount();
    await chooseDay(user, 16);
    const when = await screen.findByRole('radiogroup', { name: /^Free times on Wed/ });
    const times = within(when).getAllByRole('radio');
    expect(times).toHaveLength(4);
    expect(times[0]).toBeChecked();
    expect(times.map((time) => time.textContent)).toEqual([
      expect.stringMatching(/^08:00/),
      expect.stringMatching(/^12:00/),
      expect.stringMatching(/^03:00 PM/),
      expect.stringMatching(/^06:00 PM/),
    ]);
    expect(calls.filter((call) => call.path.endsWith('/booking/options')).pop()?.query).toMatchObject({
      date: '2030-01-16',
    });
    await user.click(screen.getByRole('button', { name: /^Reserve 08:00/ }));
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    expect(posted(calls)).toEqual([{ resourceId: 3, startTime: berlin(8, 16), durationMinutes: 60 }]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('books another suggestion with a note', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
    mount();
    await chooseDay(user, 16);
    await user.click(await screen.findByRole('radio', { name: /^06:00 PM/ }));
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Signs');
    await user.click(submit());
    await waitFor(() => expect(posted(calls)).toHaveLength(1));
    expect(posted(calls)[0]).toMatchObject({ startTime: berlin(18, 16), note: 'Signs' });
  });

  it('keeps the day and asks the server again when the duration changes, also one without a button', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/booking/options': ({ query }: Call) => ({
        body: query.date
          ? bookingOptionsFixture({
              durationMinutes: Number(query.durationMinutes ?? 60),
              suggestions: [
                {
                  kind: 'day',
                  startTime: berlin(9, 16),
                  endTime: berlin(9 + Number(query.durationMinutes ?? 60) / 60, 16),
                },
              ],
            })
          : bookingOptionsFixture(),
      }),
      'POST /': reservationFixture(),
    });
    mount();
    await chooseDay(user, 16);
    const presets = await screen.findByRole('radiogroup', { name: 'How long?' });
    expect(within(presets).getAllByRole('radio')).toHaveLength(3);
    await user.click(within(presets).getByRole('radio', { name: '2 hr' }));
    await waitFor(() => expect(screen.getAllByRole('radio', { name: /^09:00/ })).toHaveLength(1));
    expect(screen.getByRole('radiogroup', { name: /^Free times on Wed/ })).toBeInTheDocument();

    const durations = await openSelect(user, 'reservations-booking-duration');
    expect(durations).toHaveLength(8);
    await user.click(screen.getByRole('option', { name: '3 hr 30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    await waitFor(() => expect(posted(calls)).toEqual([expect.objectContaining({ durationMinutes: 210 })]));
  });

  it('changes the suggestions with the day', async () => {
    const user = userEvent.setup();
    mockFetch(bookingRoutes());
    mount();
    await chooseDay(user, 16);
    expect(await screen.findByRole('radiogroup', { name: /^Free times on Wed/ })).toBeInTheDocument();
    await user.click(dayButton(17));
    expect(await screen.findByRole('radiogroup', { name: /^Free times on Thu/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('radio', { name: /^08:00/ })).toHaveLength(1));
  });

  it('lets nobody pick a suggestion of the day before while the new day loads', async () => {
    const user = userEvent.setup();
    mockFetch(bookingRoutes());
    mount();
    await chooseDay(user, 16);
    const other = await screen.findByRole('button', { name: 'Other time on this day' });
    await waitFor(() => expect(other).toBeEnabled());
    const original = vi.mocked(fetch).getMockImplementation() as typeof fetch;
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).includes('date=2030-01-17') ? new Promise(() => undefined) : original(input, init),
    );
    await user.click(dayButton(17));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Other time on this day' })).toBeDisabled());
    for (const radio of screen.getAllByRole('radio', { name: /^\d\d:00/ })) expect(radio).toBeDisabled();
    expect(submit()).toBeDisabled();
  });

  it('says so when nothing is free on the day and keeps the calendar to choose another', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /resources/3/booking/options': ({ query }: Call) => ({
        body: bookingOptionsFixture(query.date ? { suggestions: [], preselected: -1 } : {}),
      }),
    });
    mount();
    await chooseDay(user, 16);
    expect(await screen.findByText(/Nothing is free on this day for 1 hr/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Other time on this day' })).not.toBeInTheDocument();
    expect(dayButton(17)).toBeEnabled();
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
    expect(await screen.findByText('Choose a day')).toBeInTheDocument();
  });

  it('asks for approval where a manager has to approve', async () => {
    const user = userEvent.setup();
    mockFetch(bookingRoutes({ approvalRequired: true }));
    mount();
    await chooseDay(user, 16);
    expect(await screen.findByRole('button', { name: /^Request 08:00/ })).toBeEnabled();
    expect(screen.getByText(/A manager has to approve this booking/)).toBeInTheDocument();
  });

  describe('maintenance', () => {
    const maintenance = [{ startTime: berlin(7, 16), endTime: berlin(10, 16) }];

    it('warns when the chosen time overlaps it, names it and still books', async () => {
      const user = userEvent.setup();
      const calls = mockFetch({ ...bookingRoutes({ maintenance }), 'POST /': reservationFixture() });
      mount();
      await chooseDay(user, 16);
      const warning = await screen.findByText(/in maintenance from .* until about/);
      expect(warning).toHaveTextContent(/07:00 AM until about.*10:00 AM/);
      expect(warning).toHaveTextContent('It may not be usable at this time.');
      await user.click(screen.getByRole('radio', { name: /^12:00/ }));
      expect(screen.queryByText(/in maintenance from/)).not.toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: /^08:00/ }));
      await user.click(submit());
      await waitFor(() => expect(posted(calls)).toEqual([expect.objectContaining({ startTime: berlin(8, 16) })]));
    });

    it('says "no known end" for a maintenance without an end', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes({ maintenance: [{ startTime: berlin(7, 16), endTime: null }] }));
      mount();
      await chooseDay(user, 16);
      expect(await screen.findByText(/with no known end/)).toBeInTheDocument();
      await waitFor(() => expect(submit()).toBeEnabled());
    });

    it('does not warn without maintenance', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes());
      mount();
      await otherTime(user, 16);
      await waitFor(() => expect(submit()).toBeEnabled());
      expect(screen.queryByText(/in maintenance from/)).not.toBeInTheDocument();
    });

    it('offers the starts inside it under other time, and warns once one of them is picked', async () => {
      const user = userEvent.setup();
      const calls = mockFetch({
        ...bookingRoutes({ maintenance: [{ startTime: berlin(16, 16), endTime: berlin(20, 16) }] }),
        'GET /resources/3/booking/day': (call: Call) => ({
          body: bookingDayFixture(call.query, [8, 9, 12, 15, 16, 17]),
        }),
        'POST /': reservationFixture(),
      });
      mount();
      await otherTime(user, 16);
      expect(document.querySelector('[data-kind="maintenance"]')).toBeInTheDocument();
      await waitFor(() => expect(submit()).toBeEnabled());
      expect(screen.queryByText(/in maintenance from/)).not.toBeInTheDocument();
      // 16:00 and 17:00 lie inside the maintenance and are offered all the same.
      expect(await openSelect(user, 'reservations-booking-start')).toHaveLength(6);
      await user.click(screen.getByRole('option', { name: /^04:00 PM/ }));
      expect(await screen.findByText(/in maintenance from .*04:00 PM until about/)).toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: /^Reserve 04:00 PM/ }));
      await waitFor(() => expect(posted(calls)).toEqual([expect.objectContaining({ startTime: berlin(16, 16) })]));
    });
  });

  describe('other time', () => {
    it('starts near the suggestion and offers every free start in a list', async () => {
      const user = userEvent.setup();
      const calls = mockFetch({ ...bookingRoutes(), 'POST /': reservationFixture() });
      mount();
      await otherTime(user);
      expect(screen.getByRole('button', { name: /^Today, Tue/ })).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: /^Reserve 08:00/ })).toBeEnabled();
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
      await chooseDay(user);
      (await screen.findByRole('button', { name: 'Other time on this day' })).focus();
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
      expect(legend).toHaveTextContent('You');
      expect(legend).not.toHaveTextContent('Your booking');
    });

    it('drags the start along the bar and asks for the day once, on release', async () => {
      const user = userEvent.setup();
      const calls = mockFetch(bookingRoutes());
      mount();
      await otherTime(user);
      const bar = await screen.findByRole('img', { name: /^Times of the day/ });
      await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/08:00 AM/));
      bar.getBoundingClientRect = () => ({ left: 0, width: 1200 }) as DOMRect;
      const dayCalls = () => calls.filter((call) => call.path.endsWith('/booking/day')).length;
      const before = dayCalls();
      fireEvent.pointerDown(bar, { clientX: 50, pointerId: 1, isPrimary: true, button: 0 });
      // Over the reserved time from 10:00: the block jumps to 12:00, then follows the pointer to 15:00.
      fireEvent.pointerMove(bar, { clientX: 400, pointerId: 1 });
      expect(byCy('reservations-booking-chosen')).toHaveTextContent(/12:00 PM.*01:00 PM/);
      fireEvent.pointerMove(bar, { clientX: 720, pointerId: 1 });
      expect(byCy('reservations-booking-chosen')).toHaveTextContent(/03:00 PM.*04:00 PM/);
      // Screen readers hear only the time picked, not every step of the drag.
      expect(byCy('reservations-booking-chosen-announced')).toHaveTextContent(/08:00 AM/);
      expect(dayCalls()).toBe(before);
      fireEvent.pointerUp(bar, { clientX: 720, pointerId: 1 });
      fireEvent.click(bar, { clientX: 720 });
      expect(await screen.findByRole('button', { name: /^Reserve 03:00 PM/ }, { timeout: 5000 })).toBeInTheDocument();
      expect(byCy('reservations-booking-chosen-announced')).toHaveTextContent(/03:00 PM.*04:00 PM/);
      expect(dayCalls()).toBe(before + 1);
    });

    it('shows the end day of a booking over several days', async () => {
      const user = userEvent.setup();
      mockFetch(bookingRoutes({ durationMinutes: 2880, maxDurationMinutes: 2880 }));
      mount();
      await otherTime(user);
      await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Tue.*08:00.*–.*Thu.*08:00/));
    });

    it('says when the day has no room and leads back to the suggestions', async () => {
      const user = userEvent.setup();
      mockFetch({
        ...bookingRoutes(),
        'GET /resources/3/booking/day': ({ query }: Call) => ({ body: bookingDayFixture(query, []) }),
      });
      mount();
      await chooseDay(user);
      await user.click(await screen.findByRole('button', { name: 'Other time on this day' }));
      expect(await screen.findByText(/Nothing is free on this day for 1 hr/)).toBeInTheDocument();
      expect(submit()).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Back to the suggested times' }));
      expect(await screen.findByRole('radiogroup', { name: /^Free times on Tue/ })).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: /^Reserve 08:00/ })).toBeEnabled();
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
      await chooseDay(user, 16);
      await user.click(await screen.findByRole('button', { name: /^Reserve 08:00/ }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/08:00.* was just taken\./);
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
      await chooseDay(user, 16);
      await user.click(await screen.findByRole('button', { name: /^Reserve 08:00/ }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('You already have a booking that overlaps this time.');
      expect(alert).toHaveTextContent('Nothing else is free around it.');
    });

    it('explains any other reason in a dialog', async () => {
      const user = userEvent.setup();
      mockFetch({ ...bookingRoutes(), 'POST /': refuse({ code: 'LEAD_TIME_TOO_SHORT' }) });
      mount();
      await chooseDay(user, 16);
      await user.click(await screen.findByRole('button', { name: /^Reserve 08:00/ }));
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
