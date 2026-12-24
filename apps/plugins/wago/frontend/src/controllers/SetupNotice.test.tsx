import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AUTOMATIC_CLAIM_FAILED } from '../../../shared/commissioning';
import type { CommissioningSession } from '../api/client';
import { session } from '../commissioning/commissioning.test-fixture';
import { SetupNotice } from './SetupNotice';

afterEach(cleanup);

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
    render(<SetupNotice session={{ ...waiting, enrollmentExpiresAt: inOneMinute() }} claimed={false} />);
    expect(screen.getByText(RETRIED)).toBeTruthy();
    expect(screen.queryByText(AUTOMATIC_CLAIM_FAILED)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('no longer promises a retry once the enrollment has expired', () => {
    render(<SetupNotice session={waiting} claimed={false} />);
    expect(screen.getByText('Enrollment expired')).toBeTruthy();
    expect(screen.queryByText(RETRIED)).toBeNull();
  });

  it('does not call the enrollment expired when the controller was claimed by hand', () => {
    render(<SetupNotice session={{ ...waiting, failureReason: null }} claimed />);
    expect(screen.queryByText('Enrollment expired')).toBeNull();
  });

  it('asks for recovery after an interrupted claim', () => {
    const interrupted = {
      ...waiting,
      state: 'claim_interrupted',
      progressStep: 'Claim interrupted; recovery required',
    };
    render(<SetupNotice session={interrupted as CommissioningSession} claimed />);
    expect(screen.getByText('Claim interrupted; recovery required')).toBeTruthy();
  });

  it('shows any other saved failure as it is', () => {
    render(<SetupNotice session={{ ...session, failureReason: 'Commissioning was interrupted.' }} claimed={false} />);
    expect(screen.getByRole('alert').textContent).toBe('Commissioning was interrupted.');
  });
});
