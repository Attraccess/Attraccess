import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@attraccess/ui';
import { SupervisionMode, UseGetCurrentKeyFn } from '@attraccess/react-query-client';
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
const INITIAL_NETWORK = {
  permissions: [] as string[],
  supervisionMode: SupervisionMode.SUPERVISION_ALLOWED,
  namesStatus: 200,
  /** Undefined: refused with 403 without resources.read, as on the server. */
  sessionStatus: undefined as number | undefined,
  inUse: false,
  /** 403: the installation has no license for the maintenance module. */
  maintenancesStatus: 200,
  underMaintenance: false,
  namesRequests: 0,
};
const network = { ...INITIAL_NETWORK };

function answer(path: string): [number, unknown] {
  if (path === '/api/users/me') {
    return [200, { id: 1, username: 'me', effectivePermissions: network.permissions }];
  }
  if (path === `/api/resources/${RESOURCE_ID}/introducers/names`) {
    network.namesRequests += 1;
    if (network.namesStatus !== 200) return [network.namesStatus, { message: 'refused' }];
    return [200, [{ userId: 2, username: 'alex', displayName: 'Alex', role: 'introducer' }]];
  }
  if (path === `/api/resources/${RESOURCE_ID}`) {
    return [200, createMockResource({ id: RESOURCE_ID, supervisionMode: network.supervisionMode })];
  }
  if (path.endsWith('/forms/requirements')) return [200, []];
  if (path.endsWith('/usage/can-control')) return [200, { canControl: false }];
  if (path.endsWith('/usage/active')) {
    // The server refuses activity reads along with the names for users without resources.read.
    const status = network.sessionStatus ?? (network.permissions.length ? 200 : 403);
    if (status !== 200) return [status, { message: 'refused' }];
    const usage = { id: 5, resourceId: RESOURCE_ID, userId: 2, startTime: '2000-01-01T00:00:00Z', endTime: null };
    return [200, { usage: network.inUse ? usage : null, usages: network.inUse ? [usage] : [], maxParallelSessions: 1 }];
  }
  if (path.endsWith('/maintenances')) {
    if (network.maintenancesStatus !== 200) return [network.maintenancesStatus, { message: 'refused' }];
    const running = { id: 1, resourceId: RESOURCE_ID, startTime: '2000-01-01T00:00:00Z', endTime: null };
    return [200, { data: network.underMaintenance ? [running] : [], total: 0 }];
  }
  return [404, { message: 'not stubbed' }];
}

const createQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, refetchOnWindowFocus: false } } });

function open(queryClient = createQueryClient()) {
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Providers>
          <ToastProvider>
            <ResourceUsageSession
              resourceId={RESOURCE_ID}
              resource={createMockResource({ id: RESOURCE_ID, supervisionMode: network.supervisionMode })}
            />
          </ToastProvider>
        </Providers>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { queryClient, unmount };
}

/** Lets a stretch of time pass, long enough for retries and the 10-second refresh. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const startButton = () => screen.queryByRole('button', { name: 'Start Using Resource' });
/** The drawer mounts when this wait ends, so what it requests is only seen after a further one. */
async function openDrawer() {
  fireEvent.click(startButton() as HTMLElement);
  await pass(1000);
}
const askButton = () => document.querySelector('[data-cy="ask-for-introduction"]');

describe('ResourceUsageSession introducer names', () => {
  beforeEach(() => {
    Object.assign(network, INITIAL_NETWORK);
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
  ])('asks for no names without resources.read (%s)', async (_case, supervisionMode, underMaintenance) => {
    Object.assign(network, { namesStatus: 403, supervisionMode, underMaintenance });
    open();
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');
    // The maintenance notice takes the place of the start controls.
    expect(!!startButton()).toBe(!underMaintenance);

    await pass(15_000);

    expect(network.namesRequests).toBe(0);
    expect(notice).toBeInTheDocument();
    expect(askButton()).not.toBeInTheDocument();
  });

  it('opens the supervised-start drawer without asking for names it may not read', async () => {
    network.namesStatus = 403;
    open();
    await pass(1000);

    await openDrawer();
    await pass(1000);

    expect(screen.getByText('No authorized supervisors are currently available.')).toBeInTheDocument();
    expect(network.namesRequests).toBe(0);
  });

  // Window focus and a live reconnect repeat every read, as invalidateQueries does here.
  it.each([
    ['the session read', 200],
    ['the session and maintenance reads', 403],
  ])('keeps the content mounted when a refetch repeats %s refused before', async (_case, maintenancesStatus) => {
    network.maintenancesStatus = maintenancesStatus;
    const { queryClient } = open();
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

  it('shows no start controls on a later visit until the session read that failed before has answered', async () => {
    Object.assign(network, { permissions: ['resources.read'], sessionStatus: 404 });
    const first = open();
    await pass(1000);
    expect(startButton()).toBeInTheDocument();
    first.unmount();

    Object.assign(network, { sessionStatus: 200, inUse: true });
    open(first.queryClient);
    await pass(50);
    expect(startButton()).not.toBeInTheDocument();
    expect(screen.queryByText('You need an introduction first')).not.toBeInTheDocument();

    await pass(1000);
    expect(startButton()).not.toBeInTheDocument();
    expect(screen.getByText('You need an introduction first')).toBeInTheDocument();
  });

  it('stops asking once the permission is removed while the page is open', async () => {
    network.permissions = ['resources.read'];
    const { queryClient } = open();
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');

    Object.assign(network, { permissions: [], namesStatus: 403 });
    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: UseGetCurrentKeyFn() });
    });
    await pass(1000);
    const afterRemoval = network.namesRequests;
    await pass(30_000);

    expect(network.namesRequests).toBe(afterRemoval);
    expect(notice).toBeInTheDocument();
  });

  it('does not ask again from a component that mounts after a 403, also with names loaded before', async () => {
    network.permissions = ['resources.read'];
    open();
    await pass(1000);
    expect(screen.getByText('Alex')).toBeInTheDocument();

    network.namesStatus = 403;
    await pass(10_000);
    const afterRefusal = network.namesRequests;
    await openDrawer();
    await pass(1000);

    expect(screen.getByText('Supervisor required')).toBeInTheDocument();
    expect(network.namesRequests).toBe(afterRefusal);
  });

  it('asks once when the server refuses with 403 and keeps the content mounted', async () => {
    Object.assign(network, { permissions: ['resources.read'], namesStatus: 403 });
    open();
    await pass(1000);
    const notice = screen.getByText('You need an introduction first');

    await pass(15_000);

    expect(network.namesRequests).toBe(1);
    expect(notice).toBeInTheDocument();
  });

  it('keeps the content mounted through retries and refreshes while the request fails with 500', async () => {
    Object.assign(network, { permissions: ['resources.read'], namesStatus: 500 });
    open();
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
    network.permissions = ['resources.read'];
    open();
    await pass(1000);

    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(askButton()).toBeInTheDocument();
    const first = network.namesRequests;

    await pass(20_000);

    expect(network.namesRequests - first).toBe(2);
  });
});
