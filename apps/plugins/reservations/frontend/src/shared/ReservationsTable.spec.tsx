import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReservationsApiError } from '../api';
import { berlin, reservationFixture } from '../test-utils';
import type { Reservation } from '../lib/types';
import { ReservationsTable } from './ReservationsTable';

afterEach(cleanup);

const renderTable = (props: Partial<ComponentProps<typeof ReservationsTable>> = {}) =>
  render(
    <MemoryRouter>
      <ReservationsTable
        items={[]}
        timezone="UTC"
        ariaLabel="Bookings"
        onAction={vi.fn()}
        onChange={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );

describe('ReservationsTable', () => {
  it('shows a spinner, not the empty state, while loading', () => {
    renderTable({ isPending: true });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('No bookings')).not.toBeInTheDocument();
  });

  it('shows the error with a retry button instead of an empty list', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderTable({ error: new ReservationsApiError('boom', 500), onRetry });
    expect(screen.getByText('Bookings could not be loaded')).toBeInTheDocument();
    expect(screen.queryByText('No bookings')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows the empty state only when loaded and empty', () => {
    renderTable();
    expect(screen.getByText('No bookings')).toBeInTheDocument();
  });

  it('offers the actions the API allows and shows why a booking was rejected', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const rejected = reservationFixture({
      id: 8,
      status: 'rejected',
      decisionReason: 'Machine is broken',
      canCancel: false,
      canKeep: false,
      canChange: false,
    }) as unknown as Reservation;
    // Keep is the answer to "Are you still coming?", never a row action, whatever the API allows.
    const open = reservationFixture({
      canKeep: true,
      awaitsConfirmation: true,
      canDecide: true,
    }) as unknown as Reservation;
    renderTable({ items: [open, rejected], onAction });
    expect(screen.getByText('Reason: Machine is broken')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onAction).toHaveBeenCalledWith('approve', open);
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeInTheDocument();
  });

  it('shows the requested new time next to the current one and lets the holder take it back', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onChange = vi.fn();
    const booking = reservationFixture({
      startTime: berlin(12),
      endTime: berlin(13),
      change: { id: 4, requestedAt: null, startTime: berlin(9), endTime: berlin(10) },
      canWithdrawChange: true,
    }) as unknown as Reservation;
    renderTable({ items: [booking], timezone: 'Europe/Berlin', onAction, onChange });
    expect(screen.getByText(/12:00 PM – 01:00 PM/)).toBeInTheDocument();
    expect(screen.getByText(/^New time: .*09:00 AM – 10:00 AM/)).toHaveTextContent('Waiting for approval');
    await user.click(screen.getByRole('button', { name: 'Withdraw change' }));
    expect(onAction).toHaveBeenCalledWith('withdraw-change', booking);
    await user.click(screen.getByRole('button', { name: 'Change time' }));
    expect(onChange).toHaveBeenCalledWith(booking);
  });
});
