import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { DashboardWidgetSize } from '@attraccess/plugins-frontend-sdk';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../test-utils/sdk-mock';
import { BUILT_IN_WIDGETS } from './builtInWidgets';
import { RecentlyUsedWidget } from './RecentlyUsedWidget';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

type LiveSubscription = { topic: string; enabled?: boolean; onUpdate: (event: unknown) => void };
const state = vi.hoisted(() => ({
  subscriptions: [] as LiveSubscription[],
  restricted: new Set<string>(),
  start: vi.fn(),
  flowOptions: undefined as { onStarted?: () => void; onStartFailed?: () => void } | undefined,
}));

vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (props: LiveSubscription) => void state.subscriptions.push(props),
}));
vi.mock('../../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: (action: string) => state.restricted.has(action) }),
}));
vi.mock('../../../components/networkRestriction/NetworkRestrictedHint', () => ({
  NetworkRestrictedHint: ({ actions }: { actions: string }) =>
    state.restricted.has(actions) ? <p>Not allowed from this network</p> : null,
}));
// The start flow has its own tests (StartSessionControls); here only the widget's use of it counts.
vi.mock('../../resources/usage/components/StartSessionControls/useStartSessionFlow', () => ({
  useStartSessionFlow: (resourceId: number, options?: { onStarted?: () => void }) => {
    state.flowOptions = options;
    return { resource: { id: resourceId }, start: state.start, isStarting: false, dialogs: <p>Start dialogs</p> };
  },
}));

const machine = (id: number, fields: Record<string, unknown> = {}) => ({
  resource: { id, name: `Machine ${id}`, type: 'machine' },
  lastUsedAt: '2026-12-19T09:00:00.000Z',
  canStart: true,
  inUseByMe: false,
  ...fields,
});
const entries = (count: number) => Array.from({ length: count }, (_, index) => machine(index + 1));
const listRecentlyUsed = (list: unknown[]) =>
  vi.mocked(sdk.getRecentlyUsedResources).mockResolvedValue(sdkResult(list) as never);

let client: QueryClient;
function renderWidget(widget: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{widget}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const at = (size: DashboardWidgetSize) => ({ size, isPreview: false });
const rows = (container: HTMLElement) => container.querySelectorAll('[data-cy="dashboard-recently-used-row"]');

beforeEach(() => {
  state.subscriptions = [];
  state.restricted = new Set();
  state.flowOptions = undefined;
  state.start.mockReset();
  vi.mocked(sdk.getOneResourceById).mockResolvedValue(sdkResult({ id: 1 }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RecentlyUsedWidget', () => {
  it('is offered in the resources group after My sessions, in all sizes', () => {
    const ids = BUILT_IN_WIDGETS.filter((widget) => widget.group === 'resources').map((widget) => widget.id);
    expect(ids.indexOf('recently-used')).toBe(ids.indexOf('my-sessions') + 1);
    expect(BUILT_IN_WIDGETS.find((widget) => widget.id === 'recently-used')).toMatchObject({
      page: '/resources',
      sizes: ['small', 'medium', 'large'],
      defaultSize: 'medium',
    });
  });

  it.each([
    ['small', 1],
    ['medium', 3],
    ['large', 7],
  ] as const)(
    'lists the %s number of resources, each linking to its page, from one request for 7',
    async (size, count) => {
      listRecentlyUsed(entries(7));
      const { container } = renderWidget(<RecentlyUsedWidget {...at(size)} />);

      await screen.findByRole('link', { name: 'Machine 1' });
      expect(rows(container)).toHaveLength(count);
      expect(screen.getByRole('link', { name: 'Machine 1' })).toHaveAttribute('href', '/resources/1');
      expect(vi.mocked(sdk.getRecentlyUsedResources).mock.calls[0][0]).toMatchObject({ query: { limit: 7 } });
    },
  );

  it('shows when a resource was last used on medium and large tiles, not on small ones', async () => {
    listRecentlyUsed(entries(1));
    const small = renderWidget(<RecentlyUsedWidget {...at('small')} />);
    await screen.findByRole('link', { name: 'Machine 1' });
    expect(small.container.querySelector('[data-cy="dashboard-recently-used-last-used"]')).toBeNull();
    small.unmount();

    renderWidget(<RecentlyUsedWidget {...at('medium')} />);
    expect(await screen.findByText(/^Last used /)).toBeInTheDocument();
  });

  it('says "Used just now" for a use under a minute ago', async () => {
    listRecentlyUsed([machine(1, { lastUsedAt: new Date().toISOString() })]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findByText('Used just now')).toBeInTheDocument();
  });

  it('shows Start only where the API says the user may start, and only icon-sized on a small tile', async () => {
    listRecentlyUsed([machine(1), machine(2, { canStart: false })]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findAllByRole('button', { name: /^Start / })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Start Machine 1' })).toHaveTextContent('Start');
    expect(screen.queryByRole('button', { name: 'Start Machine 2' })).toBeNull();
  });

  it('shows Start as an icon on a small tile', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('small')} />);

    expect(await screen.findByRole('button', { name: 'Start Machine 1' })).toHaveTextContent('');
  });

  it('lists doors that only open their page', async () => {
    listRecentlyUsed([machine(5, { resource: { id: 5, name: 'Front door', type: 'door' }, canStart: false })]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findByRole('link', { name: 'Front door' })).toHaveAttribute('href', '/resources/5');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows a hint instead of Start on a machine the user runs', async () => {
    listRecentlyUsed([machine(1, { inUseByMe: true, canStart: false })]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findByText('In use by you')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('puts the in-use hint below the name on a small tile, so the name keeps its room', async () => {
    listRecentlyUsed([machine(1, { inUseByMe: true, canStart: false })]);
    renderWidget(<RecentlyUsedWidget {...at('small')} />);

    const link = await screen.findByRole('link', { name: 'Machine 1' });
    expect(link.parentElement).toContainElement(screen.getByText('In use by you'));
  });

  it('asks nothing per row until Start is pressed', async () => {
    listRecentlyUsed(entries(7));
    renderWidget(<RecentlyUsedWidget {...at('large')} />);

    expect(await screen.findAllByRole('button', { name: /^Start / })).toHaveLength(7);
    expect(state.flowOptions).toBeUndefined();
    expect(sdk.getOneResourceById).not.toHaveBeenCalled();
    expect(sdk.resourceUsageStartReadiness).not.toHaveBeenCalled();
    expect(sdk.resourceUsageStartBlocked).not.toHaveBeenCalled();
  });

  it('runs the start flow, with its dialogs, when Start is pressed, and again on the next press', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);
    const start = await screen.findByRole('button', { name: 'Start Machine 1' });

    await userEvent.click(start);
    await waitFor(() => expect(state.start).toHaveBeenCalledTimes(1));
    expect(state.flowOptions).toMatchObject({ pollReadiness: false });
    expect(screen.getByText('Start dialogs')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Machine 1' })).toBe(start);

    await userEvent.click(start);
    await waitFor(() => expect(state.start).toHaveBeenCalledTimes(2));
  });

  it('keeps an open dialog when a refresh no longer offers Start', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start Machine 1' }));
    await screen.findByText('Start dialogs');

    listRecentlyUsed([machine(1, { canStart: false })]);
    await client.invalidateQueries();

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Start Machine 1' })).toBeNull());
    expect(screen.getByText('Start dialogs')).toBeInTheDocument();
  });

  it('keeps an open dialog when a refresh moves its machine off a small tile', async () => {
    listRecentlyUsed([machine(1), machine(2)]);
    renderWidget(<RecentlyUsedWidget {...at('small')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start Machine 1' }));
    await screen.findByText('Start dialogs');

    listRecentlyUsed([machine(2), machine(1)]);
    await client.invalidateQueries();

    await screen.findByRole('link', { name: 'Machine 2' });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Machine 1' })).toBeNull());
    expect(screen.getByText('Start dialogs')).toBeInTheDocument();
  });

  it('refreshes the list and the running sessions after a start', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start Machine 1' }));
    await waitFor(() => expect(state.flowOptions).toBeDefined());
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    state.flowOptions?.onStarted?.();

    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toContain('GetRecentlyUsedResources');
    expect(keys[1]).toContain('"onlyInUseByMe":true');
  });

  it('refreshes the list after the server refused a start, since what the row offered is out of date', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start Machine 1' }));
    await waitFor(() => expect(state.flowOptions).toBeDefined());
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    state.flowOptions?.onStartFailed?.();

    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toContain('GetRecentlyUsedResources');
  });

  it('disables Start under a network restriction and says why', async () => {
    state.restricted = new Set([NetworkRestrictedAction.UsageStart]);
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findByRole('button', { name: 'Start Machine 1' })).toBeDisabled();
    expect(screen.getByText('Not allowed from this network')).toBeInTheDocument();
  });

  it('leaves the network hint out where no row offers Start', async () => {
    state.restricted = new Set([NetworkRestrictedAction.UsageStart]);
    listRecentlyUsed([machine(5, { resource: { id: 5, name: 'Front door', type: 'door' }, canStart: false })]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    await screen.findByRole('link', { name: 'Front door' });
    expect(screen.queryByText('Not allowed from this network')).toBeNull();
  });

  it('does nothing when Start is pressed in a gallery preview', async () => {
    listRecentlyUsed([machine(1)]);
    renderWidget(<RecentlyUsedWidget size="medium" isPreview />);

    await userEvent.click(await screen.findByRole('button', { name: 'Start Machine 1' }));

    expect(state.start).not.toHaveBeenCalled();
    expect(state.flowOptions).toBeUndefined();
    expect(state.subscriptions.length).toBeGreaterThan(0);
    expect(state.subscriptions.every((subscription) => subscription.enabled === false)).toBe(true);
  });

  it('shows a loading state, then an error state', async () => {
    vi.mocked(sdk.getRecentlyUsedResources).mockRejectedValue(new Error('offline') as never);
    const { container } = renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(container.querySelector('[data-cy="dashboard-widget-loading"]')).not.toBeNull();
    expect(await screen.findByText('This widget could not be loaded.')).toBeInTheDocument();
  });

  it('points to the resources when the user has not used any', async () => {
    listRecentlyUsed([]);
    renderWidget(<RecentlyUsedWidget {...at('medium')} />);

    expect(await screen.findByText("You haven't used any resources yet.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse resources' })).toHaveAttribute('href', '/resources');
  });

  it('refreshes after a session event of a listed resource, once, and ignores other resources', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      listRecentlyUsed(entries(2));
      renderWidget(<RecentlyUsedWidget {...at('medium')} />);
      await screen.findByRole('link', { name: 'Machine 1' });
      const live = state.subscriptions.filter((subscription) => subscription.topic === 'resources-status').at(-1);
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const event = (resourceId: number) => ({
        resourceId,
        eventType: 'resource.usage.session_started',
        timestamp: 'x',
      });

      const refreshes = () =>
        invalidate.mock.calls.filter(([filters]) =>
          JSON.stringify(filters?.queryKey).includes('GetRecentlyUsedResources'),
        ).length;

      live?.onUpdate(event(99));
      live?.onUpdate({ ...event(1), eventType: 'resource.updated' });
      expect(refreshes()).toBe(0);
      live?.onUpdate(event(1));
      live?.onUpdate(event(2));
      await vi.advanceTimersByTimeAsync(400);
      expect(refreshes()).toBe(0);
      await vi.advanceTimersByTimeAsync(1_200);
      expect(refreshes()).toBe(1);

      live?.onUpdate(event(2));
      await vi.advanceTimersByTimeAsync(1_600);
      expect(refreshes()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
