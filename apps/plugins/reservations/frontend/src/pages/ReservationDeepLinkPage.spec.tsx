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

const findPrompt = (id: number) =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-cy="reservations-confirm-prompt-${id}"]`);
    if (!found) throw new Error(`no prompt for ${id}`);
    return found;
  });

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

  it('shows the question on action=keep without a dialog, and confirms only on "Yes, I\'m coming"', async () => {
    const user = userEvent.setup();
    let kept = false;
    const calls = mockFetch({
      'GET /7': () => ({ body: reservationFixture({ awaitsConfirmation: !kept }) }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'POST /7/keep': () => {
        kept = true;
        return { body: reservationFixture() };
      },
    });
    mount('/reservations/7?action=keep');
    const question = await findPrompt(7);
    expect(question).toHaveTextContent('Are you still coming?');
    expect(question).toHaveTextContent(
      /Your booking of Laser starts on .*Jun.* at 10:00 AM\. Confirm that you still need it/,
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);

    await user.click(within(question).getByRole('button', { name: "Yes, I'm coming" }));
    const done = await screen.findByRole('alertdialog');
    expect(done).toHaveTextContent('See you then');
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual(['/7/keep']);
    expect(document.querySelector('[data-cy="reservations-confirm-prompt-7"]')).toBeNull();
    // The answer was just given: the refetched booking awaits nothing, but that is no reason for the notice.
    expect(document.querySelector('[data-cy="reservations-detail-not-awaiting"]')).toBeNull();
    await user.click(within(done).getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('my page')).toBeInTheDocument();
  });

  it('shows the question without an action parameter too, and its cancel opens the usual confirmation', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /7': reservationFixture({ awaitsConfirmation: true }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7');
    const question = await findPrompt(7);
    // "Cancel booking" is offered once, in the question, not again among the page's actions.
    expect(screen.getAllByRole('button', { name: 'Cancel booking' })).toHaveLength(1);
    await user.click(within(question).getByRole('button', { name: 'Cancel booking' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Cancel this booking?');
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

  it('says an open booking needs no confirmation when action=keep comes too late or after a change', async () => {
    mockFetch({
      'GET /7': reservationFixture({ awaitsConfirmation: false }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7?action=keep');
    expect(
      await screen.findByText('This booking needs no confirmation right now. It stays as it is.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Are you still coming?')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText('Times in Europe/Berlin')).toBeInTheDocument();
  });

  it('warns that a booking that is over or cancelled is no longer active', async () => {
    mockFetch({
      'GET /7': reservationFixture({ status: 'cancelled', canCancel: false, canChange: false }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7?action=keep');
    expect(await screen.findByText('This booking is no longer active.')).toBeInTheDocument();
  });

  it('warns when cancelling is no longer possible', async () => {
    mockFetch({
      'GET /7': reservationFixture({ canCancel: false }),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
    });
    mount('/reservations/7?action=cancel');
    expect(await screen.findByText('This booking can no longer be cancelled.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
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
