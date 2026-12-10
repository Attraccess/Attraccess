import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WagoResourceDiagnostics } from '../../../diagnostics-types';
import WagoPlugin from '../plugin';
import { useResourceDiagnosticsSection } from './useResourceDiagnosticsSection';

type Controller = WagoResourceDiagnostics['controllers'][number];

const controller = (extra: Partial<Controller> = {}): Controller => ({
  controllerId: 7,
  name: 'Workshop',
  status: 'online',
  since: null,
  unavailable: false,
  referencesTruncated: false,
  references: [],
  ...extra,
});
const reference: Controller['references'][number] = {
  nodeId: 'node-1',
  resourceId: 4,
  flowId: 6,
  channelId: 'output',
  control: true,
  href: '/resources/4/flows/6?node=node-1',
  invalid: true,
  conflict: true,
  conflictResourceIds: [9],
  conflictResources: [{ id: 9, name: 'Outlet', flowId: 12, flowName: 'Main' }],
  conflictResourceFlows: [{ resourceId: 9, flowId: 12 }],
  conflictFlowIds: [3],
  conflictFlows: [{ id: 3, name: null }],
};
const diagnostics = (extra: Partial<WagoResourceDiagnostics> = {}): WagoResourceDiagnostics => ({
  resourceId: 4,
  controllers: [controller()],
  invalidControllerReferences: 0,
  truncated: false,
  ...extra,
});

let client: QueryClient;
let allowed: boolean;
const access = { subscribe: () => () => undefined, getSnapshot: () => allowed };

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  allowed = true;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

const respond = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );
const mount = () =>
  renderHook(() => useResourceDiagnosticsSection(4, access), {
    wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
async function section(body: WagoResourceDiagnostics): Promise<ResourceSectionState> {
  respond(body);
  const { result } = mount();
  await waitFor(() => expect(result.current.isLoading).toBeFalsy());
  return result.current;
}

it('reports a healthy controller as online with a link to it', async () => {
  expect(await section(diagnostics())).toEqual({
    summary: { value: 'Online', hint: 'Workshop' },
    attention: [],
    link: { label: 'Open controller', href: '/wago/controllers/7/configuration' },
  });
});

it('puts an unreachable controller first', async () => {
  const state = await section(
    diagnostics({
      controllers: [controller({ status: 'offline', since: '2030-01-15T09:00:00.000Z' })],
      invalidControllerReferences: 1,
    }),
  );
  expect(state.summary).toEqual({ value: 'Offline', hint: 'Workshop', tone: 'danger', count: 2 });
  expect(state.attention?.[0]).toMatchObject({
    severity: 'danger',
    title: 'Controller Workshop not reachable',
    action: { href: '/wago/controllers/7/configuration' },
  });
  expect(state.attention?.[0].detail).toMatch(/^Last heartbeat: /);
});

it('lists every setup problem with its link', async () => {
  const state = await section(
    diagnostics({
      controllers: [
        controller({ references: [reference, reference] }),
        controller({ controllerId: 8, name: 'Lab', status: 'unknown', unavailable: true }),
      ],
      invalidControllerReferences: 2,
      truncated: true,
    }),
  );
  expect(state.summary).toEqual({ value: '4 setup problems', hint: 'Workshop, Lab', tone: 'warning', count: 4 });
  expect(state.attention?.map((item) => [item.id, item.action?.href])).toEqual([
    ['missing-7-node-1', reference.href],
    ['conflict-7-node-1', reference.href],
    ['unavailable-8', '/wago/controllers/8/configuration'],
    ['invalid-controllers', '/resources/4/flows'],
    ['incomplete', undefined],
  ]);
  expect(state.attention?.[1].detail).toContain('Outlet (flow "Main"), #3 (global flow)');
  expect(state.link).toEqual({ label: 'Open WAGO controllers', href: '/wago' });
});

it('does not claim online for a controller it cannot judge', async () => {
  const state = await section(diagnostics({ controllers: [controller({ status: 'unknown' })] }));
  expect(state.summary?.value).toBe('Status unknown');
});

it('stops claiming online when polling fails', async () => {
  respond(diagnostics());
  const { result } = mount();
  await waitFor(() => expect(result.current.summary?.value).toBe('Online'));
  vi.mocked(fetch).mockRejectedValue(new Error('Unavailable'));
  await client.refetchQueries();
  await waitFor(() => expect(result.current.summary?.value).toBe('Status unknown'));
});

it('is empty without WAGO use, after a failed lookup and without permission', async () => {
  expect(await section(diagnostics({ controllers: [] }))).toEqual({ isEmpty: true });
  client.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('Unavailable');
    }),
  );
  const failed = mount();
  await waitFor(() => expect(failed.result.current).toEqual({ isEmpty: true }));
  allowed = false;
  vi.mocked(fetch).mockClear();
  client.clear();
  expect(mount().result.current).toEqual({ isEmpty: true });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps polling after a failed first lookup, so an unreachable controller still shows up', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('Unavailable')));
    const { result } = mount();
    await waitFor(() => expect(result.current).toEqual({ isEmpty: true }));
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(diagnostics({ controllers: [controller({ status: 'offline' })] }))),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(result.current.summary?.value).toBe('Offline'));
    expect(result.current.attention?.[0]).toMatchObject({ title: 'Controller Workshop not reachable' });
  } finally {
    vi.useRealTimers();
  }
});

it('does not poll a resource that does not use WAGO', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await section(diagnostics({ controllers: [] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('contributes a manager section', () => {
  const [contribution] = new WagoPlugin().getSlotContributions();
  expect(contribution).toMatchObject({ zone: 'manage', audience: 'managers', title: 'WAGO controller' });
});
