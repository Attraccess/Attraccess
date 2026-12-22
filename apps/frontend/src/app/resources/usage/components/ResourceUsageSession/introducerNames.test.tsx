import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@attraccess/ui';
import { SupervisionMode } from '@attraccess/react-query-client';
import { ResourceUsageSession } from './index';
import { ToastProvider } from '../../../../../components/toastProvider';
import { configureApiClient } from '../../../../../api';
import { shouldRetryQuery } from '../../../../../api/retryRules';
import { createMockResource } from '../../../../../test-utils/fixtures';

// Real children, hooks and QueryClient: only the network is replaced (ATT-1440).
vi.mock('../../../../../utils/live-updates', () => ({
  useLiveUpdates: () => undefined,
  stopLiveUpdates: () => undefined,
}));

const RESOURCE_ID = 7;
const network = { permissions: [] as string[], namesStatus: 200, underMaintenance: false, namesRequests: 0 };

function answer(path: string): [number, unknown] {
  if (path === '/api/users/me') {
    return [200, { id: 1, username: 'me', effectivePermissions: network.permissions }];
  }
  if (path === `/api/resources/${RESOURCE_ID}/introducers/names`) {
    network.namesRequests += 1;
    if (network.namesStatus !== 200) return [network.namesStatus, { message: 'refused' }];
    return [200, [{ userId: 2, username: 'alex', displayName: 'Alex', role: 'introducer' }]];
  }
  if (path.endsWith('/usage/can-control')) return [200, { canControl: false }];
  if (path.endsWith('/usage/active')) {
    // The server refuses activity reads along with the names for users without resources.read.
    if (!network.permissions.length) return [403, { message: 'refused' }];
    return [200, { usage: null, usages: [], maxParallelSessions: 1 }];
  }
  if (path.endsWith('/maintenances')) {
    const running = { id: 1, resourceId: RESOURCE_ID, startTime: '2000-01-01T00:00:00Z', endTime: null };
    return [200, { data: network.underMaintenance ? [running] : [], total: 0 }];
  }
  return [404, { message: 'not stubbed' }];
}

async function open(supervisionMode = SupervisionMode.SUPERVISION_ALLOWED) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: shouldRetryQuery, refetchOnWindowFocus: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Providers>
          <ToastProvider>
            <ResourceUsageSession
              resourceId={RESOURCE_ID}
              resource={createMockResource({ id: RESOURCE_ID, supervisionMode })}
            />
          </ToastProvider>
        </Providers>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

/** Lets a stretch of time pass, long enough for retries and the 10-second refresh. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const askButton = () => document.querySelector('[data-cy="ask-for-introduction"]');

describe('ResourceUsageSession introducer names', () => {
  beforeEach(() => {
    Object.assign(network, { permissions: [], namesStatus: 200, underMaintenance: false, namesRequests: 0 });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', async (request: Request) => {
      // An answer takes a while: without it the loop this guards against would never let the clock move.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const [status, body] = answer(new URL(request.url).pathname);
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    });
    configureApiClient();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ['supervision allowed', SupervisionMode.SUPERVISION_ALLOWED, false],
    ['supervision required', SupervisionMode.SUPERVISION_REQUIRED, false],
    ['under maintenance', SupervisionMode.SUPERVISION_ALLOWED, true],
  ])('asks for no names without resources.read (%s)', async (_case, mode, underMaintenance) => {
    Object.assign(network, { namesStatus: 403, underMaintenance });
    await open(mode);
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');

    await pass(15_000);

    expect(network.namesRequests).toBe(0);
    expect(notice).toBeInTheDocument();
    expect(askButton()).not.toBeInTheDocument();
  });

  it('keeps the content mounted when a window focus or live reconnect repeats the refused reads', async () => {
    const queryClient = await open();
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');

    await act(async () => {
      void queryClient.invalidateQueries();
    });
    await pass(50);

    expect(notice).toBeInTheDocument();
    await pass(1000);
    expect(notice).toBeInTheDocument();
  });

  it('asks once when the server refuses with 403 and keeps the content mounted', async () => {
    Object.assign(network, { permissions: ['resources.read'], namesStatus: 403 });
    await open();
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');

    await pass(15_000);

    expect(network.namesRequests).toBe(1);
    expect(notice).toBeInTheDocument();
  });

  it('keeps the content mounted through retries and refreshes while the request fails with 500', async () => {
    Object.assign(network, { permissions: ['resources.read'], namesStatus: 500 });
    await open();
    await pass(10_000);
    const notice = screen.getByText('You need an introduction first');
    const afterRetries = network.namesRequests;

    await pass(60_000);

    expect(notice).toBeInTheDocument();
    // At most one request and its three retries per 10-second refresh.
    expect(network.namesRequests - afterRetries).toBeGreaterThan(0);
    expect(network.namesRequests - afterRetries).toBeLessThanOrEqual(24);
  });

  it('shows the introducers, the ask button and refreshes the list every 10 seconds', async () => {
    Object.assign(network, { permissions: ['resources.read'] });
    await open();
    await pass(1000);

    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(askButton()).toBeInTheDocument();
    const first = network.namesRequests;

    await pass(20_000);

    expect(network.namesRequests - first).toBe(2);
  });
});
