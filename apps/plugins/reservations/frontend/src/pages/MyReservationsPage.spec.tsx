import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookingRoutes, mockFetch, renderWithProviders, reservationFixture, type Call } from '../test-utils';
import { MyReservationsPage } from './MyReservationsPage';

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MyReservationsPage', () => {
  it('names the timezone, links to the manage page from GET /manage/access and loads no manage list', async () => {
    const calls = mockFetch({
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'GET /mine': [reservationFixture()],
      'GET /manage/access': { isManager: true },
      'GET /ical/feeds': [],
    });
    renderWithProviders(<MyReservationsPage />);
    expect(await screen.findByText('Times in Europe/Berlin')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Manage reservations' })).toHaveAttribute(
      'href',
      '/reservations/manage',
    );
    expect(screen.getAllByRole('link', { name: 'Laser' })[0]).toHaveAttribute('href', '/reservations/7');
    expect(calls.some((call) => call.path === '/manage')).toBe(false);
  });

  it('asks "Are you still coming?" at the top, once per booking awaiting it, and never offers Keep in a row', async () => {
    mockFetch({
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'GET /mine': (call: Call) => ({
        body:
          call.query.scope === 'past'
            ? []
            : [
                reservationFixture({ id: 7, awaitsConfirmation: true }),
                reservationFixture({ id: 8, resourceName: 'Lathe', awaitsConfirmation: true }),
                reservationFixture({ id: 9, canKeep: true }),
              ],
      }),
      'GET /manage/access': { isManager: false },
      'GET /ical/feeds': [],
    });
    renderWithProviders(<MyReservationsPage />);
    await waitFor(() => expect(document.querySelectorAll('[data-cy^="reservations-confirm-prompt-"]')).toHaveLength(2));
    const lathe = document.querySelector('[data-cy="reservations-confirm-prompt-8"]');
    expect(lathe).toHaveTextContent('Your booking of Lathe starts on');
    expect(screen.getAllByText('Are you still coming?')).toHaveLength(2);
    const upcoming = screen.getByText('Upcoming');
    expect(lathe?.compareDocumentPosition(upcoming) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep' })).not.toBeInTheDocument();
  });

  it('waits for the plugin timezone before showing times', async () => {
    let answer: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mockFetch({
      'GET /mine': [reservationFixture()],
      'GET /manage/access': { isManager: false },
      'GET /ical/feeds': [],
    });
    const mocked = vi.mocked(fetch);
    const original = mocked.getMockImplementation();
    mocked.mockImplementation(async (input, init) => {
      if (String(input).includes('/settings/global')) {
        await settled;
        return { ok: true, status: 200, text: async () => '{"timezone":"UTC","defaultTimezone":"UTC"}' } as Response;
      }
      return (original as typeof fetch)(input, init);
    });
    renderWithProviders(<MyReservationsPage />);
    await waitFor(() => expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0));
    expect(screen.queryByRole('link', { name: 'Laser' })).not.toBeInTheDocument();
    answer();
    expect(await screen.findByText('Times in UTC')).toBeInTheDocument();
    expect((await screen.findAllByRole('link', { name: 'Laser' })).length).toBeGreaterThan(0);
  });

  it('opens the change dialog from the list', async () => {
    const user = userEvent.setup();
    mockFetch({
      ...bookingRoutes(),
      'GET /settings/global': { timezone: 'Europe/Berlin', defaultTimezone: 'UTC' },
      'GET /mine': ({ query }: Call) => ({ body: query.scope === 'upcoming' ? [reservationFixture()] : [] }),
      'GET /manage/access': { isManager: false },
      'GET /ical/feeds': [],
    });
    renderWithProviders(<MyReservationsPage />);
    await user.click(await screen.findByRole('button', { name: 'Change time' }));
    expect(await screen.findByRole('dialog', { name: 'Change booking of Laser' })).toBeInTheDocument();
  });
});
