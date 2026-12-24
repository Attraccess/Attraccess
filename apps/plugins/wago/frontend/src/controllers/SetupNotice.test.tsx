import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AUTOMATIC_CLAIM_FAILED } from '../../../backend/commissioning/sessions/claim-failure';
import type { CommissioningSession } from '../api/client';
import { session } from '../commissioning/commissioning.test-fixture';
import { SetupNotice } from './SetupNotice';

afterEach(cleanup);

const announced = { trustState: 'untrusted', connectivity: 'untrusted' } as const;
const enrolled = { trustState: 'claimed', connectivity: 'online' } as const;
const inOneMinute = () => new Date(Date.now() + 60_000).toISOString();
const RETRIED = 'Claim interrupted; it will be retried automatically';
const waiting: CommissioningSession = {
  ...session,
  state: 'awaiting_discovery',
  failureReason: AUTOMATIC_CLAIM_FAILED,
  progressStep: RETRIED,
  progressDetail: 'No action is needed.',
};

describe('SetupNotice', () => {
  it('says that a failed claim is repeated, without an alert for each attempt', () => {
    render(<SetupNotice session={{ ...waiting, enrollmentExpiresAt: inOneMinute() }} controller={announced} />);
    expect(screen.getByText(RETRIED)).toBeTruthy();
    expect(screen.queryByText(AUTOMATIC_CLAIM_FAILED)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('no longer promises a retry once the enrollment has expired', () => {
    render(<SetupNotice session={waiting} controller={announced} />);
    expect(screen.getByText('Enrollment expired')).toBeTruthy();
    expect(screen.queryByText(RETRIED)).toBeNull();
  });

  it('keeps the reason why starting the enrollment again failed', () => {
    render(<SetupNotice session={{ ...waiting, failureReason: 'Starting again failed.' }} controller={announced} />);
    expect(screen.getByText('Enrollment expired')).toBeTruthy();
    expect(screen.getByText('Starting again failed.')).toBeTruthy();
  });

  it.each([null, AUTOMATIC_CLAIM_FAILED])('says nothing once the controller was claimed by hand (%s)', (reason) => {
    const { container } = render(<SetupNotice session={{ ...waiting, failureReason: reason }} controller={enrolled} />);
    expect(container.textContent).toBe('');
  });

  it('asks for recovery after an interrupted claim, unless the controller connected after all', () => {
    const interrupted: CommissioningSession = {
      ...waiting,
      state: 'claim_interrupted',
      progressStep: 'Claim interrupted; recovery required',
    };
    const { rerender, container } = render(
      <SetupNotice session={interrupted} controller={{ ...enrolled, connectivity: 'stale' }} />,
    );
    expect(screen.getByText('Claim interrupted; recovery required')).toBeTruthy();
    rerender(<SetupNotice session={interrupted} controller={enrolled} />);
    expect(container.textContent).toBe('');
  });

  it('shows any other saved failure as it is', () => {
    render(
      <SetupNotice session={{ ...session, failureReason: 'Commissioning was interrupted.' }} controller={announced} />,
    );
    expect(screen.getByRole('alert').textContent).toBe('Commissioning was interrupted.');
  });
});
