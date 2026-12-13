import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { berlin, bookingRoutes, mockFetch, renderWithProviders, TODAY } from '../test-utils';
import { DayPicker } from './DayPicker';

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

function mount(initial: string, onChange = vi.fn(), timezone = 'Europe/Berlin') {
  const calls = mockFetch(bookingRoutes());
  function Host() {
    const [value, setValue] = useState(initial);
    return (
      <DayPicker
        resourceId={3}
        reservationId={7}
        durationMinutes={60}
        timezone={timezone}
        today={TODAY}
        lastDay="2030-03-20"
        value={value}
        onChange={(date) => {
          onChange(date);
          setValue(date);
        }}
      />
    );
  }
  renderWithProviders(<Host />);
  return { calls, onChange };
}

type User = ReturnType<typeof userEvent.setup>;
const openCalendar = async (user: User) => {
  await user.click(screen.getByRole('button', { name: /choose another day/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Pick a day' });
  await waitFor(() => expect(dialog.querySelector('[data-mark="mostly"]')).toBeInTheDocument());
  return dialog;
};
/** The button of a day in the grid, by its number. */
const day = (number: number) =>
  screen
    .getAllByRole('button')
    .filter((button) => button.closest('[role="gridcell"]') && !button.closest('[data-outside-month]'))
    .find((button) => button.textContent === String(number)) as HTMLElement;

describe('DayPicker', () => {
  it('shows a month from Monday on, marked for the duration', async () => {
    const user = userEvent.setup();
    const { calls } = mount('2030-01-16');
    const dialog = await openCalendar(user);
    const grid = within(dialog).getByRole('grid');
    const headers = Array.from(grid.querySelectorAll('thead th')).map((cell) => cell.textContent);
    expect(headers[0]).toMatch(/^M/);
    expect(headers).toHaveLength(7);
    expect(calls.find((call) => call.path.endsWith('/booking/month'))?.query).toEqual({
      month: '2030-01',
      durationMinutes: '60',
      reservationId: '7',
    });
    expect(day(17)).toHaveAccessibleDescription(/Mostly free/);
    expect(day(19)).toHaveAccessibleDescription(/Some left/);
    expect(day(17).closest('[role="gridcell"]')).not.toHaveAttribute('aria-disabled', 'true');
    // Full, past.
    expect(day(18).closest('[role="gridcell"]')).toHaveAttribute('aria-disabled', 'true');
    expect(day(14).closest('[role="gridcell"]')).toHaveAttribute('aria-disabled', 'true');
    expect(dialog).toHaveTextContent('Grey: unavailable');
  });

  it('marks today with a ring and the chosen day as selected', async () => {
    const user = userEvent.setup();
    mount('2030-01-16');
    await openCalendar(user);
    expect(day(15)).toHaveAccessibleName(/^Today/);
    expect(day(15).className).toContain('rv:ring-accent');
    expect(day(16).className).not.toContain('rv:ring-accent');
    expect(day(16).closest('[role="gridcell"]')).toHaveAttribute('aria-selected', 'true');
  });

  it('shows both when the chosen day is today', async () => {
    const user = userEvent.setup();
    mount('2030-01-15');
    await openCalendar(user);
    const ring = day(15).querySelector('[data-cy="reservations-today-in-fill"]');
    expect(ring).toBeInTheDocument();
    expect(document.querySelectorAll('[data-cy="reservations-today-in-fill"]')).toHaveLength(1);
  });

  it('takes "today" from the plugin timezone, not from the browser', async () => {
    // Berlin is already on the 16th at this moment, the plugin's zone is not.
    const user = userEvent.setup();
    vi.setSystemTime(new Date('2030-01-15T23:30:00.000Z'));
    mount('2030-01-16', vi.fn(), 'Etc/GMT+12');
    await openCalendar(user);
    expect(day(15)).toHaveAccessibleName(/^Today/);
  });

  it('picks a free day, closes, and ignores a full one', async () => {
    const user = userEvent.setup();
    const { onChange } = mount('2030-01-16');
    await openCalendar(user);
    await user.click(day(18));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(day(19));
    expect(onChange).toHaveBeenCalledWith('2030-01-19');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^Sat.*19.*choose another day/ })).toBeInTheDocument();
  });

  it('can be used with the keyboard', async () => {
    const user = userEvent.setup();
    const { onChange } = mount('2030-01-16');
    await openCalendar(user);
    await waitFor(() => expect(day(16)).toHaveFocus());
    await user.keyboard('{ArrowRight}{Enter}');
    expect(onChange).toHaveBeenCalledWith('2030-01-17');
  });

  it('shows the current month with Today and keeps the chosen day', async () => {
    const user = userEvent.setup();
    const { onChange } = mount('2030-02-20');
    const dialog = await openCalendar(user);
    const today = () => within(dialog).getByRole('button', { name: 'Today' });
    const month = () => within(dialog).getByRole('button', { name: /choose another month/ });
    expect(month()).toHaveTextContent('February 2030');
    await user.click(today());
    expect(month()).toHaveTextContent('January 2030');
    expect(today()).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Previous month' })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stops at the last bookable month', async () => {
    const user = userEvent.setup();
    mount('2030-02-20');
    const dialog = await openCalendar(user);
    const next = () => within(dialog).getByRole('button', { name: 'Next month' });
    await user.click(next());
    expect(within(dialog).getByRole('button', { name: /choose another month/ })).toHaveTextContent('March 2030');
    expect(next()).toBeDisabled();
  });

  it('jumps to a month that can be booked', async () => {
    const user = userEvent.setup();
    mount('2030-01-16');
    await openCalendar(user);
    await user.click(screen.getByRole('button', { name: /choose another month/ }));
    const months = await screen.findByRole('group', { name: 'Pick a month' });
    expect(screen.getByText(/^You can book until Wed.*20/)).toBeInTheDocument();
    expect(within(months).getByRole('button', { name: 'April 2030' })).toBeDisabled();
    expect(within(months).getByRole('button', { name: 'January 2030' })).toHaveAttribute('aria-current', 'date');
    await user.click(within(months).getByRole('button', { name: 'March 2030' }));
    expect(await screen.findByRole('button', { name: /choose another month/ })).toHaveTextContent('March 2030');
    await user.click(screen.getByRole('button', { name: /choose another month/ }));
    // Filled is the month of the chosen day, not the one the calendar shows.
    const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect([pressed('January 2030'), pressed('March 2030')]).toEqual(['true', 'false']);
    await user.click(await screen.findByRole('button', { name: 'Today' }));
    expect(await screen.findByRole('button', { name: /choose another month/ })).toHaveTextContent('January 2030');
  });
});
