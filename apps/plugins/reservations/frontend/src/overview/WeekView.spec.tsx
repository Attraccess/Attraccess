import '@testing-library/jest-dom/vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Availability } from '../lib/types';
import { mockFetch, renderWithProviders } from '../test-utils';
import { WeekView } from './WeekView';

const availability = {
  resourceId: 3,
  enabled: true,
  timezone: 'Europe/Berlin',
  isManager: false,
  canBook: { allowed: true, reason: null },
  reservations: [],
  maintenance: [],
} as unknown as Availability;

vi.setConfig({ testTimeout: 30_000 });

// A Tuesday, 10:00 in Europe/Berlin. Only Date is faked; it keeps running from there.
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

describe('WeekView', () => {
  it('marks the selected view for assistive technology', async () => {
    const user = userEvent.setup();
    mockFetch({ 'GET /resources/3/availability': availability });
    renderWithProviders(<WeekView resourceId={3} availability={availability} />);
    // A single-selection toggle group is a radio group: the chosen view is announced as checked.
    expect(await screen.findByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Week' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Day' })).not.toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Day' }));
    expect(screen.getByRole('radio', { name: 'Day' })).toBeChecked();
  });

  it('keeps its navigation when another range fails to load', async () => {
    const user = userEvent.setup();
    let requests = 0;
    mockFetch({
      'GET /resources/3/availability': () => (++requests === 1 ? { body: availability } : { status: 500, body: {} }),
    });
    renderWithProviders(<WeekView resourceId={3} availability={availability} />);
    await user.click(await screen.findByRole('button', { name: 'Later' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Earlier' })).toBeEnabled();
    expect(screen.getByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
  });
});
