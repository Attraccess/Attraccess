import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { berlin, bookingRoutes, mockFetch, reservationFixture } from '../test-utils';
import { ReservationDeepLinkPage } from './ReservationDeepLinkPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationDeepLinkPage />} />
          <Route path="/reservations" element={<p>my page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('ReservationDeepLinkPage', () => {
  it('only reads on open and asks for confirmation before cancelling', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /7': reservationFixture(),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'POST /7/cancel': reservationFixture({ status: 'cancelled' }),
    });
    mount('/reservations/7?action=cancel');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Cancel this booking?');
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.path === '/7/cancel')).toBe(true));
    expect(await screen.findByText('my page')).toBeInTheDocument();
  });

  it('asks before keeping and does nothing when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /7': reservationFixture(),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7?action=keep');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Keep this booking?');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  it('shows no dialog without an action parameter', async () => {
    mockFetch({ 'GET /7': reservationFixture(), 'GET /settings/global': { timezone: 'UTC', defaultTimezone: 'UTC' } });
    mount('/reservations/7');
    expect(await screen.findByText('Laser')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('ignores unknown actions instead of warning that cancelling is impossible', async () => {
    mockFetch({ 'GET /7': reservationFixture(), 'GET /settings/global': { timezone: 'UTC', defaultTimezone: 'UTC' } });
    mount('/reservations/7?action=foo');
    expect(await screen.findByText('Laser')).toBeInTheDocument();
    expect(screen.queryByText(/can no longer be/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('warns only when the requested action is not possible for the booking', async () => {
    mockFetch({
      'GET /7': reservationFixture({ canKeep: false }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7?action=keep');
    expect(await screen.findByText('This booking can no longer be kept.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText('Times in Europe/Berlin')).toBeInTheDocument();
  });

  it('never shows the warning next to the dialog of a possible action', async () => {
    mockFetch({
      'GET /7': reservationFixture(),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    const seen: boolean[] = [];
    const observer = new MutationObserver(() =>
      seen.push(document.body.textContent?.includes('can no longer') ?? false),
    );
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    mount('/reservations/7?action=cancel');
    await screen.findByRole('alertdialog');
    observer.disconnect();
    expect(seen.some(Boolean)).toBe(false);
  });

  it('shows a requested new time, lets a manager decide, and stays on the page', async () => {
    const user = userEvent.setup();
    const change = { id: 4, requestedAt: null, startTime: berlin(9, 17), endTime: berlin(10, 17) };
    const calls = mockFetch({
      'GET /7': reservationFixture({ change, canDecideChange: true, mine: false }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'POST /7/change/approve': reservationFixture(),
    });
    mount('/reservations/7');
    expect(await screen.findByText(/^New time: 01\/17\/2030, 09:00 AM/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve new time' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Approve new time' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ changeId: 4 }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByText('Laser')).toBeInTheDocument();
  });

  it('opens the change dialog', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /7': reservationFixture(),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7');
    await user.click(await screen.findByRole('button', { name: 'Change time' }));
    expect(await screen.findByRole('dialog', { name: 'Change booking of Laser' })).toBeInTheDocument();
  });
});
