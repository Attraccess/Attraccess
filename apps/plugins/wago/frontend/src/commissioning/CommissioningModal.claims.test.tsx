import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSession } from '../api/client';
import { CommissioningModal } from './CommissioningModal';
import { session } from './commissioning.test-fixture';

let client: QueryClient;
let activeSession: CommissioningSession;

function mount() {
  render(
    <QueryClientProvider client={client}>
      <CommissioningModal isOpen session={activeSession} onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  activeSession = { ...session };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const data = url.endsWith('/management')
        ? null
        : url.endsWith('/operation')
          ? { state: 'available' }
          : url.includes('/commissioning/sessions')
            ? [activeSession]
            : [];
      return { ok: true, status: 200, text: async () => JSON.stringify(data) };
    }),
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('an automatic claim that failed', () => {
  const failClaim = (enrollmentExpiresAt: string) => {
    activeSession.state = 'awaiting_discovery';
    activeSession.failureReason = 'Automatic claim failed.';
    activeSession.enrollmentExpiresAt = enrollmentExpiresAt;
  };

  it('does not ask the operator to resolve anything while it is retried', () => {
    failClaim(new Date(Date.now() + 60_000).toISOString());
    mount();
    expect(screen.queryByText('Setup could not finish')).toBeNull();
    expect(screen.queryByText('Resolve the issue below, then continue setup.')).toBeNull();
    expect(screen.getByText('Automatic claim failed.')).toBeTruthy();
  });

  it.each([
    [true, 'Start enrollment again to send the installed runtime a new one.'],
    [false, 'This setup cannot continue.'],
  ])('no longer promises a retry once the enrollment has expired (runtime installed: %s)', (installed, advice) => {
    failClaim(new Date(Date.now() - 1000).toISOString());
    activeSession.runtimeRecoveryAvailable = installed;
    activeSession.progressStep = 'Claim interrupted; it will be retried automatically';
    mount();
    expect(screen.getByText('Setup could not finish')).toBeTruthy();
    expect(screen.queryByText('Claim interrupted; it will be retried automatically')).toBeNull();
    expect(screen.getAllByText('Enrollment expired')).toHaveLength(1);
    expect(screen.getByText(new RegExp(advice))).toBeTruthy();
  });

  it('stops promising a retry when the enrollment expires while the dialog is open', async () => {
    failClaim(new Date(Date.now() + 300).toISOString());
    activeSession.progressStep = 'Claim interrupted; it will be retried automatically';
    mount();
    expect(screen.getByText('Claim interrupted; it will be retried automatically')).toBeTruthy();
    await screen.findByText('Enrollment expired');
    expect(screen.getByText('Setup could not finish')).toBeTruthy();
    expect(screen.queryByText('Claim interrupted; it will be retried automatically')).toBeNull();
  });
});

it('shows why the recovery of an interrupted claim failed', () => {
  activeSession.state = 'claim_interrupted';
  activeSession.failureReason = 'Recovery failed.';
  mount();
  expect(screen.getByText('Delivery error')).toBeTruthy();
  expect(screen.getAllByText('Recovery failed.').length).toBeGreaterThan(0);
});

describe('a claim interrupted after its credentials may have been sent', () => {
  // The reason is saved when the claim fails in a running server, but not when a restart interrupted it.
  it.each(['Automatic claim failed.', null])('asks for recovery, not for another installation (%s)', (reason) => {
    activeSession.state = 'claim_interrupted';
    activeSession.failureReason = reason;
    activeSession.progressStep = 'Claim interrupted; recovery required';
    activeSession.progressDetail = 'Do not retry installation; recover the saved runtime.';
    mount();
    expect(screen.getByText('Claim interrupted; recovery required')).toBeTruthy();
    expect(screen.getByText('Do not retry installation; recover the saved runtime.')).toBeTruthy();
    expect(screen.getByText('Setup could not finish')).toBeTruthy();
    expect(screen.getByText('Claim interrupted; recovery required').closest('[aria-live="polite"]')).toBeTruthy();
    expect(screen.queryByText('Delivery error')).toBeNull();
    expect(screen.queryByText('Correct the issue above, then retry installation.')).toBeNull();
  });
});
