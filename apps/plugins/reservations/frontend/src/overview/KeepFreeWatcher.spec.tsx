import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, renderWithProviders, reservationFixture } from '../test-utils';
import { KeepFreeWatcher } from './KeepFreeWatcher';

const availability = (extra: Record<string, unknown> = {}) => ({
  resourceId: 3,
  enabled: true,
  timezone: 'Europe/Berlin',
  reservations: [],
  maintenance: [],
  ...extra,
});

/** The viewer's own confirmed booking of resource 3 that runs right now. */
const running = () =>
  reservationFixture({
    resourceId: 3,
    startTime: new Date(Date.now() - 1_800_000).toISOString(),
    endTime: new Date(Date.now() + 1_800_000).toISOString(),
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

describe('KeepFreeWatcher', () => {
  it('does not poll for a keep-or-free question without a running booking of the viewer', async () => {
    const calls = mockFetch({
      'GET /resources/3/availability': availability({ reservations: [reservationFixture({ resourceId: 3 })] }),
      'GET /resources/3/pending-decision': null,
    });
    renderWithProviders(<KeepFreeWatcher resourceId={3} />);
    await waitFor(() => expect(calls.some((call) => call.path === '/mine')).toBe(true));
    expect(calls.some((call) => call.path.endsWith('/pending-decision'))).toBe(false);
  });

  it('asks keep or free within about 5 s after the holder stopped', async () => {
    let stopped = false;
    const calls = mockFetch({
      'GET /resources/3/availability': availability({ reservations: [running()] }),
      'GET /resources/3/pending-decision': () => ({ body: stopped ? reservationFixture({ canEndEarly: true }) : null }),
    });
    renderWithProviders(<KeepFreeWatcher resourceId={3} />);
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/pending-decision'))).toBe(true));
    stopped = true;
    expect(await screen.findByRole('alertdialog', {}, { timeout: 7_000 })).toHaveTextContent(/Keep it or free/);
  });

  it('asks keep or free after the session ended and frees the rest on request', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/availability': availability({ reservations: [running()] }),
      'GET /resources/3/pending-decision': reservationFixture({ canEndEarly: true }),
      'POST /7/end-early': reservationFixture({ status: 'completed' }),
    });
    renderWithProviders(<KeepFreeWatcher resourceId={3} />);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/Keep it or free the rest\?/);
    await user.click(screen.getByRole('button', { name: 'Free rest' }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === 'POST' && call.path === '/7/end-early')).toBe(true),
    );
  });

  it('keeps the booking when the dialog is closed with Keep the rest', async () => {
    const user = userEvent.setup();
    const calls = mockFetch({
      'GET /resources/3/availability': availability({ reservations: [running()] }),
      'GET /resources/3/pending-decision': reservationFixture({ canEndEarly: true }),
      'POST /7/keep': reservationFixture(),
    });
    renderWithProviders(<KeepFreeWatcher resourceId={3} />);
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Keep the rest' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.path === '/7/keep')).toBe(true));
  });

  it('asks again when the server holds a new pending decision after an answer', async () => {
    const user = userEvent.setup();
    let answered = false;
    mockFetch({
      'GET /resources/3/availability': availability({ reservations: [running()] }),
      'GET /resources/3/pending-decision': () => ({
        body: reservationFixture({ id: answered ? 8 : 7, canEndEarly: true }),
      }),
      'POST /7/keep': () => {
        answered = true;
        return { body: reservationFixture() };
      },
    });
    renderWithProviders(<KeepFreeWatcher resourceId={3} />);
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Keep the rest' }));
    await waitFor(() => expect(answered).toBe(true));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/Keep it or free the rest\?/);
  });
});
