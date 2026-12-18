import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingOptions, Reservation } from '../lib/types';
import { useReservationActions } from '../shared/useReservationActions';
import {
  berlin,
  bookingDayFixture,
  bookingRoutes,
  mockFetch,
  openSelect,
  renderWithProviders,
  reservationFixture,
  type Call,
} from '../test-utils';

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date(berlin(10)));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const booked = (extra: Record<string, unknown> = {}) =>
  reservationFixture({ startTime: berlin(12, 16), endTime: berlin(13, 16), ...extra }) as Reservation;

/** The dialog the way every entry point opens it, with its result dialog. */
function Host({ reservation }: Readonly<{ reservation: Reservation }>) {
  const actions = useReservationActions({ timezone: 'Europe/Berlin' });
  return (
    <>
      <button onClick={() => actions.change(reservation)}>open</button>
      {actions.dialogs}
    </>
  );
}

async function open(reservation: Reservation, answer: unknown, options: Partial<BookingOptions> = {}, routes = {}) {
  const user = userEvent.setup();
  const calls = mockFetch({ ...bookingRoutes(options), 'PATCH /7': answer, ...routes });
  renderWithProviders(<Host reservation={reservation} />);
  await user.click(screen.getByRole('button', { name: 'open' }));
  await screen.findByText(/^Current time:/);
  return { user, calls };
}

const byCy = (name: string) => document.querySelector<HTMLElement>(`[data-cy="${name}"]`);
const sent = (calls: Call[]) => calls.filter((call) => call.method === 'PATCH').map((call) => call.body);
const submit = () => byCy('reservations-change-submit') as HTMLElement;

describe('changing a booking', () => {
  it('keeps the old time visible and moves the booking', async () => {
    const moved = booked({ startTime: berlin(9, 16), endTime: berlin(10, 16) });
    const { user, calls } = await open(booked(), moved);
    expect(screen.getByText(/^Current time: Wed.*12:00/)).toBeInTheDocument();
    await waitFor(() => expect(byCy('reservations-booking-timeline-current')).toBeInTheDocument());
    expect(byCy('reservations-booking-timeline-current')?.className).toContain('rv:border-dashed');
    expect(submit()).toBeDisabled();
    // The booking's own time counts as free.
    expect(calls.find((call) => call.path.endsWith('/booking/day'))?.query).toMatchObject({
      reservationId: '7',
      date: '2030-01-16',
      near: '12:00',
    });

    await openSelect(user, 'reservations-booking-start');
    await user.click(screen.getByRole('option', { name: /^09:00/ }));
    expect(byCy('reservations-booking-timeline-current')).toBeInTheDocument();
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(submit()).toHaveTextContent('Save new time');
    await user.click(submit());
    const result = await screen.findByRole('alertdialog');
    expect(result).toHaveTextContent('New time saved');
    expect(result).toHaveTextContent(/The booking is now .*09:00/);
    expect(sent(calls)).toEqual([{ startTime: berlin(9, 16), durationMinutes: 60, changeCount: 0 }]);
  });

  it('says before and after that a manager has to approve the new time', async () => {
    const change = { id: 4, requestedAt: null, startTime: berlin(12, 16), endTime: berlin(14, 16) };
    const { user } = await open(booked(), booked({ change }), { approvalRequired: true });
    await user.click(screen.getByRole('radio', { name: '2 hr' }));
    expect(await screen.findByText(/A manager has to approve the new time/)).toBeInTheDocument();
    expect(submit()).toHaveTextContent('Request new time');
    await user.click(submit());
    const result = await screen.findByRole('alertdialog');
    expect(result).toHaveTextContent('Waiting for approval');
    expect(result).toHaveTextContent(/Until then you keep .*12:00 PM – 01:00 PM/);
  });

  it('needs no approval to shorten', async () => {
    const { user } = await open(booked(), booked(), { approvalRequired: true });
    await user.click(screen.getByRole('radio', { name: '30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(submit()).toHaveTextContent('Save new time');
    expect(screen.queryByText(/has to approve the new time/)).not.toBeInTheDocument();
  });

  it('warns about a new time inside maintenance and still saves it', async () => {
    const moved = booked({ startTime: berlin(15, 16), endTime: berlin(16, 16) });
    const maintenance = [{ startTime: berlin(14, 16), endTime: null }];
    const { user, calls } = await open(booked(), moved, { maintenance });
    // The time the booking has is no news.
    expect(screen.queryByText(/in maintenance from/)).not.toBeInTheDocument();
    await openSelect(user, 'reservations-booking-start');
    await user.click(screen.getByRole('option', { name: /^09:00/ }));
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(screen.queryByText(/in maintenance from/)).not.toBeInTheDocument();
    await openSelect(user, 'reservations-booking-start');
    await user.click(screen.getByRole('option', { name: /^03:00 PM/ }));
    expect(await screen.findByText(/with no known end/)).toBeInTheDocument();
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    await screen.findByRole('alertdialog');
    expect(sent(calls)).toEqual([{ startTime: berlin(15, 16), durationMinutes: 60, changeCount: 0 }]);
  });

  it('applies right away when a manager changes the booking of somebody else', async () => {
    const { user } = await open(booked({ mine: false }), booked({ mine: false }), { approvalRequired: true });
    const promise = () => screen.queryByText(/The change applies right away and the holder is notified/);
    // Nobody is notified about a changed note.
    expect(promise()).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '2 hr' }));
    expect(promise()).toBeInTheDocument();
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(submit()).toHaveTextContent('Save new time');
  });

  it('sends only the note when the time stays, even if the rules would not offer that time today', async () => {
    const off = booked({ startTime: berlin(10, 16), endTime: berlin(11, 16) });
    const { user, calls } = await open(off, off);
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Two sheets');
    await user.click(submit());
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Note saved');
    expect(sent(calls)).toEqual([{ note: 'Two sheets', changeCount: 0 }]);
  });

  it('starts from the requested time while a change is open', async () => {
    const change = { id: 4, requestedAt: null, startTime: berlin(9, 17), endTime: berlin(10, 17) };
    await open(booked({ change }), booked());
    expect(screen.getByText(/^Current time: Wed/)).toBeInTheDocument();
    await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Thu.*09:00/));
  });

  it('starts a manager from the time of the booking and names the time the holder asked for', async () => {
    const change = { id: 4, requestedAt: null, startTime: berlin(9, 17), endTime: berlin(10, 17) };
    const { user, calls } = await open(booked({ mine: false, change }), booked({ mine: false, change }));
    await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Wed.*12:00/));
    expect(screen.getByText(/09:00 AM – 10:00 AM/)).toBeInTheDocument();
    // A note alone must not decide about the request.
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), 'Two sheets');
    await user.click(submit());
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Note saved');
    expect(sent(calls)).toEqual([{ note: 'Two sheets', changeCount: 0 }]);
  });

  it('takes the request back when the holder chooses the time of the booking again', async () => {
    const change = { id: 4, requestedAt: null, startTime: berlin(12, 16), endTime: berlin(14, 16) };
    const { user, calls } = await open(booked({ change }), booked());
    await user.click(screen.getByRole('radio', { name: '1 hr' }));
    await waitFor(() => expect(submit()).toHaveTextContent('Withdraw change'));
    await user.click(submit());
    const result = await screen.findByRole('alertdialog');
    expect(result).toHaveTextContent('Change withdrawn');
    expect(result).not.toHaveTextContent('New time saved');
    expect(sent(calls)).toEqual([{ startTime: berlin(12, 16), durationMinutes: 60, changeCount: 0 }]);
  });

  it('changes only the end of a running booking', async () => {
    const running = booked({ startTime: berlin(9), endTime: berlin(11), endOnly: true });
    const { user, calls } = await open(
      running,
      booked({ startTime: berlin(9), endTime: berlin(12) }),
      {},
      {
        'GET /resources/3/booking/day': ({ query }: Call) => ({
          body: bookingDayFixture(query, [9], { previousDay: null, nextDay: null, longestMinutes: 180 }),
        }),
      },
    );
    expect(screen.getByText(/only its end can change/)).toBeInTheDocument();
    expect(byCy('reservations-booking-start')).not.toBeInTheDocument();
    expect(byCy('reservations-booking-day')).not.toBeInTheDocument();
    await waitFor(() => expect(byCy('reservations-booking-timeline')).toBeInTheDocument());
    const ends = await openSelect(user, 'reservations-booking-end');
    // 10:00 has passed and the server allows three hours: 10:30, 11:00, 11:30 and 12:00.
    expect(ends.map((option) => option.textContent?.slice(0, 5))).toEqual(['10:30', '11:00', '11:30', '12:00']);
    await user.click(ends[3]);
    await user.click(submit());
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('New time saved');
    expect(sent(calls)).toEqual([{ durationMinutes: 180, changeCount: 0 }]);
  });

  it('offers the nearest free time when somebody was faster', async () => {
    const nearestFree = { startTime: berlin(8, 16), endTime: berlin(9, 16) };
    const { user, calls } = await open(booked(), () => ({ status: 409, body: { code: 'OVERLAP', nearestFree } }));
    await openSelect(user, 'reservations-booking-start');
    await user.click(screen.getByRole('option', { name: /^09:00/ }));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/09:00.* was just taken/);
    await waitFor(() => expect(byCy('reservations-booking-chosen')).toHaveTextContent(/Wed.*08:00/));
    await user.click(submit());
    await waitFor(() => expect(sent(calls)).toHaveLength(2));
    expect(sent(calls)[1]).toEqual({ startTime: berlin(8, 16), durationMinutes: 60, changeCount: 0 });
  });

  it('offers the latest possible end when the end of a running booking was just taken', async () => {
    const running = booked({ startTime: berlin(9), endTime: berlin(11), endOnly: true });
    let longestMinutes = 180;
    const refuse = () => {
      longestMinutes = 150;
      const nearestFree = { startTime: berlin(9), endTime: berlin(11, 15, 30) };
      return { status: 409, body: { code: 'OVERLAP', nearestFree } };
    };
    const { user } = await open(
      running,
      refuse,
      {},
      {
        'GET /resources/3/booking/day': ({ query }: Call) => ({
          body: bookingDayFixture(query, [9], { previousDay: null, nextDay: null, longestMinutes }),
        }),
      },
    );
    await waitFor(() => expect(byCy('reservations-booking-timeline')).toBeInTheDocument());
    const ends = await openSelect(user, 'reservations-booking-end');
    await user.click(ends[3]);
    await user.click(submit());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/The time until 12:00.* was just taken/);
    expect(alert).toHaveTextContent(/Latest possible end: 11:30/);
    expect(alert).toHaveFocus();
    await waitFor(() => expect(byCy('reservations-booking-end')).toHaveTextContent(/11:30/));
  });

  it('closes after the explanation when the booking was changed elsewhere', async () => {
    const { user } = await open(booked({ changeCount: 2 }), () => ({
      status: 409,
      body: { code: 'CHANGED_MEANWHILE' },
    }));
    await user.click(screen.getByRole('radio', { name: '30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    const error = await screen.findByRole('alertdialog');
    expect(error).toHaveTextContent('This booking changed in the meantime.');
    await user.click(within(error).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(byCy('reservations-change-modal')).not.toBeInTheDocument());
  });

  it('only shortens for somebody who may not book the resource any more', async () => {
    const { user } = await open(booked(), booked(), {
      canBook: { allowed: false, reason: 'NOT_ALLOWED_TO_BOOK' },
    });
    expect(screen.getByText(/you can only shorten or cancel this booking/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '2 hr' }));
    await waitFor(() => expect(byCy('reservations-booking-chosen')).not.toBeEmptyDOMElement());
    expect(submit()).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: '30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it('says that a booking that waits for approval keeps waiting', async () => {
    const { user } = await open(booked({ status: 'pending' }), booked({ status: 'pending' }), {
      approvalRequired: true,
    });
    expect(screen.queryByText(/still waiting for approval/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '30 min' }));
    expect(await screen.findByText(/still waiting for approval, also with the new time/)).toBeInTheDocument();
  });

  it('explains any other refusal', async () => {
    const { user } = await open(booked(), () => ({ status: 409, body: { code: 'NOT_CHANGEABLE' } }));
    await user.click(screen.getByRole('radio', { name: '30 min' }));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('This booking can no longer be changed.');
  });
});
