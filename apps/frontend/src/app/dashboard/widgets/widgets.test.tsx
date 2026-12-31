import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { DashboardWidgetSize } from '@attraccess/plugins-frontend-sdk';
import { LEAVE_MS } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalanceWidget } from './BalanceWidget';
import { BUILT_IN_WIDGETS } from './builtInWidgets';
import { BUILT_IN_WIDGET_IDS } from './ids';
import { MessagesUnreadChip, MessagesWidget } from './MessagesWidget';
import { MySessionsWidget } from './MySessionsWidget';
import { MyUsageWidget } from './MyUsageWidget';
import { ReadersWidget } from './ReadersWidget';
import { ResourcesInUseWidget } from './ResourcesInUseWidget';
import { ResourcesWidget } from './ResourcesWidget';
import { TotalUsageWidget } from './TotalUsageWidget';
import { UnverifiedUsersChip, UsersWidget } from './UsersWidget';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../test-utils/sdk-mock';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

type LiveSubscription = { topic: string; enabled?: boolean; onUpdate: (event: unknown) => void };
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  subscriptions: [] as LiveSubscription[],
}));

// Captures the live subscriptions, so a test can emit events.
vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (props: LiveSubscription) => void state.subscriptions.push(props),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 7 },
    hasPermission: (permission: string) => state.permissions.has(permission),
    hasPermissionKey: (permission: string) => state.permissions.has(permission),
  }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.toastSuccess, error: state.toastError }),
}));
vi.mock('../../resourceOverview/createResourceDrawer', () => ({
  CreateResourceDrawer: ({ isOpen }: { isOpen: boolean }) =>
    isOpen && <div role="dialog" aria-label="Create resource" />,
}));
vi.mock('../../resourceOverview/resourceGroupCard/statusChip', () => ({
  StatusChip: ({ resourceId }: { resourceId: number }) => <span>Status {resourceId}</span>,
}));
vi.mock('../../user-management/invite-user-modal/index', () => ({
  InviteUserModal: ({ children }: { children: (onOpen: () => void) => ReactNode }) => (
    <>{children(() => state.toastSuccess('invite opened'))}</>
  ),
}));
vi.mock('../../resources/usage/components/SessionTimer', () => ({
  SessionTimer: ({ startTime }: { startTime: string }) => <span>Running since {startTime}</span>,
}));

function CurrentUrl() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current URL">{pathname + search}</output>;
}

function renderWidget(widget: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={widget} />
          <Route path="*" element={<CurrentUrl />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const at = (size: DashboardWidgetSize) => ({ size, isPreview: false });
const hrefs = () => screen.getAllByRole('link').map((link) => link.getAttribute('href'));
const ids = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

beforeEach(() => {
  state.permissions = new Set();
  state.subscriptions = [];
  state.toastSuccess.mockReset();
  state.toastError.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem('attraccess-motion');
});

/** What assistive technology reads: the text outside aria-hidden parts, e.g. a RollingNumber's plain value. */
function accessibleText(element: Element | null) {
  const clone = element?.cloneNode(true) as Element | undefined;
  clone?.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
  return clone?.textContent;
}

describe('MessagesWidget', () => {
  const conversation = (id: number, unreadCount = 0) => ({
    id,
    otherParticipant: { id: id + 100, username: `user${id}` },
    otherParticipantOnline: id === 1,
    lastMessage: { content: `Hello ${id}`, createdAt: '2026-11-16T08:00:00.000Z' },
    updatedAt: '2026-11-16T08:00:00.000Z',
    unreadCount,
  });
  const listConversations = (count: number) =>
    vi
      .mocked(sdk.messagingListConversations)
      .mockResolvedValue(sdkResult(ids(count).map((id) => conversation(id, id === 2 ? 4 : 0))));

  it.each([
    ['medium', 3],
    ['large', 7],
  ] as const)('links the %s number of latest conversations to their threads', async (size, count) => {
    listConversations(9);
    renderWidget(<MessagesWidget {...at(size)} />);

    expect(await screen.findByText('Hello 1')).toBeInTheDocument();
    expect(hrefs()).toEqual(ids(count).map((id) => `/messages?conversation=${id}`));
    expect(screen.getByText('4 unread').parentElement).toHaveTextContent(/^4/);
    expect(screen.getByRole('img', { name: 'Online' })).toBeInTheDocument();
  });

  it('shows the unread count and the latest sender on a small tile', async () => {
    listConversations(2);
    vi.mocked(sdk.messagingGetUnreadCount).mockResolvedValue(sdkResult({ total: 12 }));
    const { container } = renderWidget(<MessagesWidget {...at('small')} />);

    expect(await screen.findByText('Latest from user1')).toBeInTheDocument();
    await waitFor(() =>
      expect(accessibleText(container.querySelector('[data-cy="dashboard-messages-unread"]'))).toBe('12'),
    );
    expect(screen.queryByText('Hello 1')).toBeNull();
  });

  it('names who last wrote to the user, not whom the user last replied to', async () => {
    const replied = { ...conversation(1), lastMessage: { ...conversation(1).lastMessage, senderId: 7 } };
    vi.mocked(sdk.messagingListConversations).mockResolvedValue(sdkResult([replied, conversation(2)]));
    vi.mocked(sdk.messagingGetUnreadCount).mockResolvedValue(sdkResult({ total: 1 }));
    renderWidget(<MessagesWidget {...at('small')} />);

    expect(await screen.findByText('Latest from user2')).toBeInTheDocument();
  });

  it('shows the empty and the error state', async () => {
    const list = vi.mocked(sdk.messagingListConversations).mockResolvedValue(sdkResult([]));
    const { unmount } = renderWidget(<MessagesWidget {...at('medium')} />);
    expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
    unmount();

    list.mockRejectedValue(new Error('offline') as never);
    renderWidget(<MessagesWidget {...at('medium')} />);
    expect(await screen.findByText('This widget could not be loaded.')).toBeInTheDocument();
  });

  it('shows the total unread count in its header, except on a small tile', async () => {
    vi.mocked(sdk.messagingGetUnreadCount).mockResolvedValue(sdkResult({ total: 120 }));
    const { unmount } = renderWidget(<MessagesUnreadChip {...at('medium')} />);
    expect((await screen.findByText('120 unread')).parentElement).toHaveTextContent(/^99\+/);
    unmount();

    const { container } = renderWidget(<MessagesUnreadChip {...at('small')} />);
    await waitFor(() => expect(sdk.messagingGetUnreadCount).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MySessionsWidget', () => {
  const resources = (count: number) => ids(count).map((id) => ({ id, name: `Machine ${id}` }));
  function runSessions(count: number) {
    vi.mocked(sdk.getAllResources).mockResolvedValue(
      sdkResult({
        data: resources(count),
        total: count,
      }),
    );
    vi.mocked(sdk.resourceUsageGetActiveSession).mockImplementation((({
      path: { resourceId },
    }: {
      path: { resourceId: number };
    }) =>
      Promise.resolve(
        sdkResult({
          usages: [{ id: 30 + resourceId, userId: 7, startTime: `2026-11-16T08:0${resourceId % 10}:00.000Z` }],
        }),
      )) as never);
  }
  const rows = (container: HTMLElement) => container.querySelectorAll('[data-cy="dashboard-my-sessions-row"]');
  const more = (container: HTMLElement) => container.querySelector('[data-cy="dashboard-widget-more"]');

  it.each([
    ['small', 1, '+8 more'],
    ['medium', 3, null],
    ['large', 7, '+2 more'],
  ] as const)('lists the %s number of sessions', async (size, count, moreText) => {
    runSessions(9);
    const { container } = renderWidget(<MySessionsWidget {...at(size)} />);

    await screen.findByRole('link', { name: 'Machine 1' });
    expect(rows(container)).toHaveLength(count);
    if (moreText) {
      expect(more(container)).toHaveTextContent(moreText);
      expect(more(container)).toHaveAttribute('href', '/resources');
    } else {
      expect(more(container)).toBeNull();
    }
  });

  it('cuts long resource names short instead of running them under Stop', async () => {
    runSessions(1);
    renderWidget(<MySessionsWidget {...at('medium')} />);
    // HeroUI links are as wide as their text; only a block capped at the row's width can end in an ellipsis.
    expect(await screen.findByRole('link', { name: 'Machine 1' })).toHaveClass('block', 'max-w-full', 'truncate');
  });

  it('names Stop after its resource, and shows only the icon on a small tile', async () => {
    runSessions(1);
    renderWidget(<MySessionsWidget {...at('small')} />);
    const stop = await screen.findByRole('button', { name: 'Stop Machine 1' });
    expect(stop).not.toHaveTextContent('Stop');
  });

  it('lists running sessions and stops one after confirmation', async () => {
    runSessions(1);
    const end = vi.mocked(sdk.resourceUsageEndSession).mockResolvedValue(sdkResult({ resourceId: 1 }));
    renderWidget(<MySessionsWidget {...at('medium')} />);

    expect(await screen.findByRole('link', { name: 'Machine 1' })).toHaveAttribute('href', '/resources/1');
    expect(await screen.findByText('Running since 2026-11-16T08:01:00.000Z')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop Machine 1' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop your session?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));

    await waitFor(() =>
      expect(end).toHaveBeenCalledWith(expect.objectContaining({ path: { resourceId: 1 }, body: { usageId: 31 } })),
    );
    expect(state.toastSuccess).toHaveBeenCalledWith({ title: 'Your session at Machine 1 was stopped.' });
  });

  it('collapses the stopped session, then points to the resources', async () => {
    localStorage.setItem('attraccess-motion', 'calm');
    runSessions(1);
    vi.mocked(sdk.resourceUsageEndSession).mockResolvedValue(sdkResult({ resourceId: 1 }));
    const { container } = renderWidget(<MySessionsWidget {...at('medium')} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Stop Machine 1' }));
    vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop your session?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));

    await waitFor(() => expect(rows(container)[0]).toHaveAttribute('data-leaving', 'true'));
    expect(screen.queryByText('No running sessions')).toBeNull();
    expect(await screen.findByText('No running sessions', {}, { timeout: LEAVE_MS * 4 })).toBeInTheDocument();
    expect(rows(container)).toHaveLength(0);
  });

  it('tells the user when the session could not be stopped', async () => {
    runSessions(1);
    vi.mocked(sdk.resourceUsageEndSession).mockRejectedValue(new Error('offline') as never);
    renderWidget(<MySessionsWidget {...at('medium')} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Stop Machine 1' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop your session?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));

    await waitFor(() => expect(state.toastError).toHaveBeenCalled());
  });

  it('opens no confirmation in a gallery preview', async () => {
    runSessions(1);
    renderWidget(<MySessionsWidget size="medium" isPreview />);
    await userEvent.click(await screen.findByRole('button', { name: 'Stop Machine 1' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('points to the resources when no session runs', async () => {
    vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    renderWidget(<MySessionsWidget {...at('medium')} />);
    expect(await screen.findByText('No running sessions')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse resources' })).toHaveAttribute('href', '/resources');
  });
});

describe('ResourcesWidget', () => {
  it('shows live matches after a pause in typing, each linking to its resource', async () => {
    const list = vi.mocked(sdk.getAllResources).mockResolvedValue(
      sdkResult({
        data: [
          { id: 4, name: 'Laser cutter' },
          { id: 9, name: 'Laser engraver' },
        ],
        total: 2,
      }),
    );
    renderWidget(<ResourcesWidget {...at('large')} />);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search resources' }), 'Laser');
    expect(await screen.findByRole('link', { name: 'Laser cutter' })).toHaveAttribute('href', '/resources/4');
    expect(screen.getByText('Status 9')).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ query: { search: 'Laser', limit: 7 } }));
    expect(list).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'L' }));
  });

  it('says so when nothing matches', async () => {
    vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    renderWidget(<ResourcesWidget {...at('medium')} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search resources' }), 'zz');
    expect(await screen.findByText('No resources match.')).toBeInTheDocument();
    expect(sdk.getAllResources).toHaveBeenCalledWith(expect.objectContaining({ query: { search: 'zz', limit: 3 } }));
  });

  it('opens the resource overview with the term on Enter', async () => {
    vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    renderWidget(<ResourcesWidget {...at('medium')} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search resources' }), 'Laser cutter{Enter}');
    expect(await screen.findByRole('status', { name: 'Current URL' })).toHaveTextContent('/resources?q=Laser%20cutter');
  });

  it('offers creating a resource only with resources.create', async () => {
    const { unmount } = renderWidget(<ResourcesWidget {...at('medium')} />);
    expect(screen.queryByRole('button', { name: 'Create resource' })).toBeNull();
    unmount();

    state.permissions = new Set(['resources.create']);
    renderWidget(<ResourcesWidget {...at('medium')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create resource' }));
    expect(screen.getByRole('dialog', { name: 'Create resource' })).toBeInTheDocument();
  });
});

describe('ResourcesInUseWidget', () => {
  const inUse = (count: number) => ids(count).map((id) => ({ id, name: `Machine ${id}` }));

  it('counts the resources in use on a small tile', async () => {
    vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(4)));
    const { container } = renderWidget(<ResourcesInUseWidget {...at('small')} />);
    await waitFor(() =>
      expect(accessibleText(container.querySelector('[data-cy="dashboard-in-use-count"]'))).toBe('4'),
    );
    expect(screen.getByText('in use')).toBeInTheDocument();
  });

  it('lists who uses what, naming a user only when the API shares one', async () => {
    vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(5)));
    vi.mocked(sdk.resourceUsageGetActiveSession).mockImplementation((({
      path: { resourceId },
    }: {
      path: { resourceId: number };
    }) =>
      Promise.resolve(
        sdkResult({
          usages: [
            {
              id: resourceId,
              startTime: `2026-11-16T08:0${resourceId}:00.000Z`,
              ...(resourceId === 1 ? { user: { id: 3, username: 'ada' } } : {}),
            },
          ],
        }),
      )) as never);
    const { container } = renderWidget(<ResourcesInUseWidget {...at('medium')} />);

    expect(await screen.findByRole('link', { name: 'Machine 1' })).toHaveAttribute('href', '/resources/1');
    expect(container.querySelectorAll('[data-cy="dashboard-in-use-row"]')).toHaveLength(3);
    expect(await screen.findByText('ada')).toBeInTheDocument();
    expect(await screen.findByText('Running since 2026-11-16T08:02:00.000Z')).toBeInTheDocument();
    expect(screen.getAllByText(/^ada$/)).toHaveLength(1);
    // Long names end in an ellipsis instead of running into the timer.
    expect(screen.getByRole('link', { name: 'Machine 1' })).toHaveClass('block', 'max-w-full', 'truncate');
  });

  it('says so when nothing is in use', async () => {
    vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult([]));
    renderWidget(<ResourcesInUseWidget {...at('medium')} />);
    expect(await screen.findByText('Nothing is in use right now.')).toBeInTheDocument();
  });

  describe('live list', () => {
    const statusTopic = () => state.subscriptions.filter((sub) => sub.topic === 'resources-status').at(-1);
    const emit = (resourceId: number, eventType: string) =>
      act(() => statusTopic()?.onUpdate({ resourceId, eventType, timestamp: '2026-12-13T08:00:00.000Z' }));
    const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

    beforeEach(() => {
      // The shortest random wait before the list refreshes.
      vi.spyOn(Math, 'random').mockReturnValue(0);
      vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usages: [] }));
    });

    it('refetches the list shortly after a session event for a resource not listed yet', async () => {
      const list = vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(1)));
      renderWidget(<ResourcesInUseWidget {...at('medium')} />);
      expect(await screen.findByRole('link', { name: 'Machine 1' })).toBeInTheDocument();
      expect(statusTopic()?.enabled).toBe(true);

      list.mockResolvedValue(sdkResult(inUse(2)));
      emit(2, 'resource.usage.session_started');
      emit(2, 'resource.usage.session_started');
      // Spread over a random wait, not at once for every viewer.
      expect(list).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole('link', { name: 'Machine 2' })).toBeInTheDocument();
      // Events within the wait share one refresh.
      expect(list).toHaveBeenCalledTimes(2);
    });

    it('does not refetch the list for events other than sessions', async () => {
      const list = vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(1)));
      renderWidget(<ResourcesInUseWidget {...at('medium')} />);
      await screen.findByRole('link', { name: 'Machine 1' });

      emit(2, 'resource.health.changed');
      await wait(400);
      expect(list).toHaveBeenCalledTimes(1);
    });

    it('does not subscribe in the gallery preview', async () => {
      vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(1)));
      renderWidget(<ResourcesInUseWidget size="medium" isPreview />);
      await screen.findByRole('link', { name: 'Machine 1' });
      expect(statusTopic()?.enabled).toBe(false);
    });

    it('collapses the last row, then says nothing is in use', async () => {
      localStorage.setItem('attraccess-motion', 'calm');
      const list = vi.mocked(sdk.getAllResourcesInUse).mockResolvedValue(sdkResult(inUse(1)));
      const { container } = renderWidget(<ResourcesInUseWidget {...at('medium')} />);
      await screen.findByRole('link', { name: 'Machine 1' });

      list.mockResolvedValue(sdkResult([]));
      emit(1, 'resource.usage.session_ended');
      await waitFor(() =>
        expect(container.querySelector('[data-cy="dashboard-in-use-row"]')).toHaveAttribute('data-leaving', 'true'),
      );
      // Leaving rows are out of the tab order and hidden from assistive technology.
      expect(container.querySelector('[data-cy="dashboard-in-use-row"]')).toHaveAttribute('inert');
      expect(screen.queryByText('Nothing is in use right now.')).toBeNull();

      expect(
        await screen.findByText('Nothing is in use right now.', {}, { timeout: LEAVE_MS * 4 }),
      ).toBeInTheDocument();
      expect(container.querySelector('[data-cy="dashboard-in-use-row"]')).toBeNull();
    });
  });
});

describe('UsersWidget', () => {
  it('shows live matches linking to each user', async () => {
    const find = vi.mocked(sdk.findMany).mockResolvedValue(
      sdkResult({
        data: [{ id: 12, username: 'ada' }],
        total: 1,
      }),
    );
    renderWidget(<UsersWidget {...at('medium')} />);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search users' }), 'ada');
    expect(await screen.findByRole('link', { name: 'ada' })).toHaveAttribute('href', '/users/12');
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ query: { search: 'ada', limit: 3 } }));
  });

  it('opens the user list with the term on Enter', async () => {
    vi.mocked(sdk.findMany).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    renderWidget(<UsersWidget {...at('medium')} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search users' }), 'ada{Enter}');
    expect(await screen.findByRole('status', { name: 'Current URL' })).toHaveTextContent('/users?q=ada');
  });

  it('offers invitations only with users.create', async () => {
    const { unmount } = renderWidget(<UsersWidget {...at('medium')} />);
    expect(screen.queryByRole('button', { name: 'Invite user' })).toBeNull();
    unmount();

    state.permissions = new Set(['users.create']);
    renderWidget(<UsersWidget {...at('medium')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    expect(state.toastSuccess).toHaveBeenCalledWith('invite opened');
  });

  it('links the unverified users only while there are any', async () => {
    const find = vi.mocked(sdk.findMany).mockResolvedValue(sdkResult({ data: [], total: 0 }));
    const { container, unmount } = renderWidget(<UnverifiedUsersChip isEditing={false} />);
    await waitFor(() =>
      expect(find).toHaveBeenCalledWith(expect.objectContaining({ query: { emailVerified: false, limit: 1 } })),
    );
    expect(container).toBeEmptyDOMElement();
    unmount();

    find.mockResolvedValue(sdkResult({ data: [{ id: 1 }], total: 4 }));
    const { unmount: unmountLink } = renderWidget(<UnverifiedUsersChip isEditing={false} />);
    expect(await screen.findByRole('link', { name: '4 unverified' })).toHaveAttribute(
      'href',
      '/users?emailVerified=false',
    );
    unmountLink();

    // While editing, the chip is no link that could leave the dashboard.
    renderWidget(<UnverifiedUsersChip isEditing />);
    expect(await screen.findByText('4 unverified')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('BalanceWidget', () => {
  const configure = (value: number) => {
    vi.mocked(sdk.getBillingConfiguration).mockResolvedValue(sdkResult({ currency: 'EUR', minorUnit: 2 }));
    return vi.mocked(sdk.getBillingBalance).mockResolvedValue(sdkResult({ value }));
  };

  it('shows the own balance in the configured currency on a small tile', async () => {
    const balance = configure(1250);
    const transactions = vi.mocked(sdk.getBillingTransactions);
    const { container } = renderWidget(<BalanceWidget {...at('small')} />);

    expect(await screen.findByText(/EUR/)).toHaveTextContent(/12[.,]5 EUR/);
    expect(balance).toHaveBeenCalledWith(expect.objectContaining({ path: { userId: 7 } }));
    expect(container.querySelector('[data-cy="dashboard-balance-value"]')).not.toHaveClass('text-danger');
    expect(transactions).not.toHaveBeenCalled();
  });

  it('shows a negative balance in the danger colour', async () => {
    configure(-300);
    const { container } = renderWidget(<BalanceWidget {...at('small')} />);
    await screen.findByText(/EUR/);
    expect(container.querySelector('[data-cy="dashboard-balance-value"]')).toHaveClass('text-danger');
  });

  it('adds the last three transactions on a medium tile', async () => {
    configure(1250);
    const transactions = vi.mocked(sdk.getBillingTransactions).mockResolvedValue(
      sdkResult({
        data: [
          {
            id: 1,
            amount: -200,
            createdAt: '2026-11-16T08:00:00.000Z',
            resourceUsageId: 5,
            resourceUsage: { resource: { name: 'Lathe' } },
          },
          { id: 2, amount: 1000, createdAt: '2026-11-15T08:00:00.000Z', externalReference: 'sumup-1' },
          { id: 3, amount: -50, createdAt: '2026-11-14T08:00:00.000Z', initiatorId: 2 },
          { id: 4, amount: 5, createdAt: '2026-11-13T08:00:00.000Z' },
        ],
        total: 4,
      }),
    );
    const { container } = renderWidget(<BalanceWidget {...at('medium')} />);

    expect(await screen.findByText('Usage of Lathe')).toBeInTheDocument();
    expect(transactions).toHaveBeenCalledWith(expect.objectContaining({ path: { userId: 7 }, query: { limit: 3 } }));
    expect(screen.getByText('Top-up')).toBeInTheDocument();
    expect(screen.getByText('Manual transaction')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-cy="dashboard-balance-transaction"]')).toHaveLength(3);
  });

  it('shows an error when the balance cannot be loaded', async () => {
    vi.mocked(sdk.getBillingConfiguration).mockResolvedValue(sdkResult({ currency: 'EUR', minorUnit: 2 }));
    vi.mocked(sdk.getBillingBalance).mockRejectedValue(new Error('offline') as never);
    renderWidget(<BalanceWidget {...at('small')} />);
    expect(await screen.findByText('This widget could not be loaded.')).toBeInTheDocument();
  });
});

describe('ReadersWidget', () => {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const offline = (container: HTMLElement) => container.querySelector('[data-cy="dashboard-readers-offline"]');

  it('says so when no reader is paired yet instead of reporting all connected', async () => {
    vi.mocked(sdk.getReaders).mockResolvedValue(
      sdkResult([{ id: 3, name: 'New reader', pairingState: 'revoked', lastConnection: hoursAgo(90) }]),
    );
    const { container } = renderWidget(<ReadersWidget {...at('small')} />);

    expect(await screen.findByText('No paired Attractaps yet')).toBeInTheDocument();
    expect(offline(container)).toBeNull();
  });

  it('counts stale of paired readers like the readers page, in the warning colour', async () => {
    vi.mocked(sdk.getReaders).mockResolvedValue(
      sdkResult([
        { id: 1, name: 'Door', pairingState: 'paired', lastConnection: hoursAgo(1) },
        { id: 2, name: 'Lathe reader', pairingState: 'paired', lastConnection: hoursAgo(30) },
        { id: 3, name: 'New reader', pairingState: 'revoked', lastConnection: hoursAgo(90) },
      ]),
    );
    const { container } = renderWidget(<ReadersWidget {...at('small')} />);

    await waitFor(() => expect(offline(container)).toHaveTextContent('1/2'));
    expect(offline(container)).toHaveClass('text-warning');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('lists up to three stale readers on a medium tile, linking to their diagnostics', async () => {
    vi.mocked(sdk.getReaders).mockResolvedValue(
      sdkResult(
        ids(4).map((id) => ({
          id,
          name: `Reader ${id}`,
          pairingState: 'paired',
          lastConnection: hoursAgo(24 + id),
        })) as never,
      ),
    );
    renderWidget(<ReadersWidget {...at('medium')} />);

    expect(await screen.findByRole('link', { name: 'Reader 1' })).toHaveAttribute(
      'href',
      '/attractap/readers/1/diagnostics',
    );
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it('shows the success colour and says so when every reader connected lately', async () => {
    vi.mocked(sdk.getReaders).mockResolvedValue(
      sdkResult([{ id: 1, name: 'Door', pairingState: 'paired', lastConnection: hoursAgo(1) }]),
    );
    const { container } = renderWidget(<ReadersWidget {...at('medium')} />);
    expect(await screen.findByText('All Attractaps connected')).toBeInTheDocument();
    expect(offline(container)).toHaveTextContent('0/1');
    expect(offline(container)).toHaveClass('text-success');
  });
});

describe('usage widgets', () => {
  const overview = {
    today: { sessions: 1, minutes: 90, activeMembers: 1 },
    year: { sessions: 210, minutes: 24_630, activeMembers: 38 },
    topResources: [
      { resourceId: 4, resourceName: 'Printer', sessions: 90, minutes: 18_000 },
      { resourceId: 2, resourceName: 'Laser', sessions: 40, minutes: 3_000 },
    ],
  };

  it.each([
    ['small', 0],
    ['medium', 0],
    ['large', 2],
  ] as const)('shows today and this year on a %s tile', async (size, resources) => {
    vi.mocked(sdk.getMyUsageOverview).mockResolvedValue(sdkResult(overview));
    const { container } = renderWidget(<MyUsageWidget {...at(size)} />);

    expect(await screen.findByText('410.5 h')).toBeInTheDocument();
    expect(container).toHaveTextContent(/Today.*1\.5 h/);
    expect(container).not.toHaveTextContent('active member');
    expect(container.querySelectorAll('[data-cy="dashboard-usage-resource"]')).toHaveLength(resources);
  });

  it('adds the active members for the usage of everybody and links the most used resources', async () => {
    vi.mocked(sdk.getUsageOverview).mockResolvedValue(sdkResult(overview));
    vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [{ id: 4 }, { id: 2 }], total: 2 }) as never);
    renderWidget(<TotalUsageWidget {...at('large')} />);

    expect(await screen.findByText('38 active members')).toBeInTheDocument();
    expect(screen.getByText('1 active member')).toBeInTheDocument();
    expect(screen.getByText('1 session')).toBeInTheDocument();
    await waitFor(() => expect(hrefs()).toEqual(['/resources/4', '/resources/2']));
  });

  it('names a used resource the viewer may not open without linking to it', async () => {
    vi.mocked(sdk.getMyUsageOverview).mockResolvedValue(sdkResult(overview));
    const list = vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [{ id: 2 }], total: 1 }) as never);
    renderWidget(<MyUsageWidget {...at('large')} />);

    await waitFor(() => expect(hrefs()).toEqual(['/resources/2']));
    expect(screen.getByText('Printer')).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ query: { ids: [4, 2], limit: 2 } }));
  });

  it.each([
    ['getMyUsageOverview', MyUsageWidget],
    ['getUsageOverview', TotalUsageWidget],
  ] as const)('says when %s fails', async (operation, Widget) => {
    vi.mocked(sdk[operation]).mockRejectedValue(new Error('offline') as never);
    renderWidget(<Widget {...at('medium')} />);
    expect(await screen.findByText('This widget could not be loaded.')).toBeInTheDocument();
  });
});

describe('BUILT_IN_WIDGETS', () => {
  it('has one entry for each built-in id the API accepts', () => {
    expect(BUILT_IN_WIDGETS.map((widget) => widget.id).sort()).toEqual([...BUILT_IN_WIDGET_IDS].sort());
  });

  it('defaults every widget to one of its own sizes', () => {
    for (const widget of BUILT_IN_WIDGETS) expect(widget.sizes).toContain(widget.defaultSize);
  });

  it('offers the sizes and default size the requirements set per widget', () => {
    const layout = Object.fromEntries(
      BUILT_IN_WIDGETS.map(({ id, sizes, defaultSize }) => [id, { sizes: [...sizes], defaultSize }]),
    );
    expect(layout).toEqual({
      messages: { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      'my-sessions': { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      'recently-used': { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      resources: { sizes: ['medium', 'large'], defaultSize: 'medium' },
      'resources-in-use': { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      'my-usage': { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      'total-usage': { sizes: ['small', 'medium', 'large'], defaultSize: 'medium' },
      users: { sizes: ['medium', 'large'], defaultSize: 'medium' },
      'billing-balance': { sizes: ['small', 'medium'], defaultSize: 'small' },
      readers: { sizes: ['small', 'medium'], defaultSize: 'small' },
    });
  });
});
