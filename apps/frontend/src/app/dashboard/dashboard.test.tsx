import '@testing-library/jest-dom/vitest';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { PropsWithChildren } from 'react';
import { DashboardPinDto, DashboardPinItemType, UseDashboardGetPinsKeyFn } from '@attraccess/react-query-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardLanding, DashboardPage } from './index';
import { DashboardPinHeaderAccessory, DashboardPinToggle } from './DashboardPinToggle';
import { DashboardPinTargetContext, resourcePinTarget } from './pinTarget';
import { PageHeader, PageHeaderAccessoryProvider } from '@attraccess/plugins-frontend-ui';
import { useDragAccessibility, usePinReorder } from './DashboardGrid';
import { useDashboardPins } from './pins';
import { PinnablePages } from './pinnablePagesContext';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../test-utils/sdk-mock';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

const state = vi.hoisted(() => ({
  pinnable: null as unknown as PinnablePages,
  toastError: vi.fn(),
  isAuthenticated: true,
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: ({ en }: { en: Record<string, unknown> }) => ({
    t: (key: string, vars?: Record<string, unknown>) => {
      const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
      if (typeof value !== 'string') return key;
      return value.replace(/{{(\w+)}}/g, (_, name: string) => String(vars?.[name] ?? ''));
    },
  }),
}));
vi.mock('../../components/toastProvider', () => ({ useToastMessage: () => ({ error: state.toastError }) }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 7 },
    isAuthenticated: state.isAuthenticated,
    hasPermission: () => true,
    hasPermissionKey: () => true,
  }),
}));
vi.mock('./pinnablePagesContext', () => ({ usePinnablePages: () => state.pinnable }));
vi.mock('../resources/usage/components/ResourceUsageSession', () => ({
  ResourceUsageSession: ({ resourceId }: { resourceId: number }) => <div>Session controls {resourceId}</div>,
}));
vi.mock('../resourceOverview/resourceGroupCard/statusChip', () => ({
  StatusChip: ({ resourceId }: { resourceId: number }) => <div>Status {resourceId}</div>,
}));

// Stored without a chosen size; requests carry only the item, so the same shape serves both.
const page = (itemId: string) => ({ itemType: DashboardPinItemType.PAGE, itemId }) as DashboardPinDto;
const projects = { path: '/projects', title: 'Projects', icon: null, galleryGroup: 'other' };
const messages = { path: '/messages', title: 'Messages', icon: null, galleryGroup: 'other', badgeCount: 3 };

let client: QueryClient;

function CurrentUrl() {
  const { pathname, search, hash } = useLocation();
  return <output aria-label="Current URL">{pathname + search + hash}</output>;
}

function renderAt(path: string, element: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={element} />
          <Route path="/dashboard" element={element} />
          <Route path="/resources" element={<CurrentUrl />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const getPins = () => vi.mocked(sdk.dashboardGetPins);
const updatePins = () => vi.mocked(sdk.dashboardUpdatePins);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  state.pinnable = { pages: [projects, messages], titleOf: () => undefined, isHidden: () => false, isReady: true };
  state.toastError.mockReset();
  state.isAuthenticated = true;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DashboardLanding', () => {
  it.each([
    ['/', '/resources'],
    ['/?enroll=K7P-3XQ#top', '/resources?enroll=K7P-3XQ#top'],
  ])('sends a user without pins from %s to %s', async (from, to) => {
    getPins().mockResolvedValue(sdkResult([]));
    renderAt(from, <DashboardLanding />);

    expect(await screen.findByRole('status', { name: 'Current URL' })).toHaveTextContent(to);
  });

  it('shows a spinner, never the redirect, while the pins load', () => {
    getPins().mockReturnValue(new Promise(() => undefined) as never);
    const { container } = renderAt('/?enroll=K7P', <DashboardLanding />);

    expect(container.querySelector('[data-cy="dashboard-loading"]')).not.toBeNull();
    expect(screen.queryByRole('status', { name: 'Current URL' })).toBeNull();
  });

  it('keeps the dashboard when the last pin is removed on the start page', async () => {
    getPins().mockResolvedValue(sdkResult([page('/projects')]));
    updatePins().mockResolvedValue(sdkResult([]));
    renderAt('/', <DashboardLanding />);

    await userEvent.click(await screen.findByRole('button', { name: 'Edit dashboard' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Projects from dashboard' }));

    expect(await screen.findByRole('heading', { name: 'Nothing pinned yet' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Current URL' })).toBeNull();
    // Still editing, with the empty state's way to add something.
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the dashboard to a user with pins', async () => {
    getPins().mockResolvedValue(sdkResult([page('/projects')]));
    renderAt('/', <DashboardLanding />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Projects/ })).toHaveAttribute('href', '/projects');
    expect(screen.queryByRole('status', { name: 'Current URL' })).toBeNull();
  });

  it('offers a retry instead of redirecting when the pins cannot be loaded', async () => {
    const pins = getPins().mockRejectedValue(new Error('offline') as never);
    renderAt('/', <DashboardLanding />);

    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText('Could not load your dashboard')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Current URL' })).toBeNull();
    pins.mockResolvedValue(sdkResult([page('/projects')]));
    await userEvent.click(retry);

    expect(await screen.findByRole('link', { name: /Projects/ })).toBeInTheDocument();
  });
});

describe('DashboardPage', () => {
  it('explains how to pin and links to the resources when nothing is pinned', async () => {
    getPins().mockResolvedValue(sdkResult([]));
    renderAt('/dashboard', <DashboardPage />);

    expect(await screen.findByRole('heading', { name: 'Nothing pinned yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse resources' })).toHaveAttribute('href', '/resources');
  });

  it('shows page cards with their badge in the stored order', async () => {
    getPins().mockResolvedValue(sdkResult([page('/messages'), page('/projects')]));
    renderAt('/dashboard', <DashboardPage />);

    const links = await screen.findAllByRole('link', { name: /Messages|Projects/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/messages', '/projects']);
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows a removable placeholder for a page the user can no longer open', async () => {
    state.pinnable = {
      pages: [projects],
      titleOf: (path) => (path === '/users' ? 'Users' : undefined),
      isHidden: () => false,
      isReady: true,
    };
    getPins().mockResolvedValue(sdkResult([page('/users'), page('/uninstalled-plugin')]));
    const update = updatePins().mockResolvedValue(sdkResult([page('/uninstalled-plugin')]));
    renderAt('/dashboard', <DashboardPage />);

    expect(await screen.findByText('Users')).toBeInTheDocument();
    expect(screen.getByText('/uninstalled-plugin')).toBeInTheDocument();
    expect(screen.getAllByText('No longer accessible')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Remove Users from dashboard' }));

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ body: { kind: 'remove', item: page('/users') } }));
    await waitFor(() => expect(screen.queryByText('Users')).toBeNull());
  });

  it('leaves out pins of a missing module and stores a new order of the whole list', async () => {
    state.pinnable = { ...state.pinnable, isHidden: (path) => path === '/billing' };
    const stored = [page('/projects'), page('/billing'), page('/messages')];
    getPins().mockResolvedValue(sdkResult(stored));
    const update = updatePins().mockReturnValue(new Promise(() => undefined) as never);
    const { container } = renderAt('/dashboard', <DashboardPage />);

    expect(await screen.findByRole('link', { name: /Projects/ })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-cy="dashboard-card"]')).toHaveLength(2);
    expect(screen.queryByText('/billing')).toBeNull();

    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => usePinReorder(useDashboardPins().data ?? []), { wrapper });
    act(() => result.current('page:/messages', 'page:/projects'));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ body: { kind: 'move', item: page('/messages'), before: page('/projects') } }),
      ),
    );
    expect(client.getQueryData(UseDashboardGetPinsKeyFn())).toEqual([stored[2], stored[0], stored[1]]);
  });

  it('removes only the chosen pin while another one is hidden', async () => {
    state.pinnable = { ...state.pinnable, isHidden: (path) => path === '/billing' };
    getPins().mockResolvedValue(sdkResult([page('/billing'), page('/projects'), page('/messages')]));
    const update = updatePins().mockResolvedValue(sdkResult([page('/billing'), page('/messages')]));
    renderAt('/dashboard', <DashboardPage />);

    await userEvent.click(await screen.findByRole('button', { name: 'Edit dashboard' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Projects from dashboard' }));

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ body: { kind: 'remove', item: page('/projects') } }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Messages from dashboard' })).toHaveFocus());
  });

  it('shows the empty state when every pin belongs to a missing module', async () => {
    state.pinnable = { ...state.pinnable, isHidden: () => true };
    getPins().mockResolvedValue(sdkResult([page('/billing')]));
    renderAt('/dashboard', <DashboardPage />);

    expect(await screen.findByRole('heading', { name: 'Nothing pinned yet' })).toBeInTheDocument();
    expect(screen.queryByText('/billing')).toBeNull();
  });

  it('keeps the cards when a later refetch fails', async () => {
    const pins = getPins().mockResolvedValue(sdkResult([page('/projects')]));
    renderAt('/dashboard', <DashboardPage />);
    expect(await screen.findByRole('link', { name: /Projects/ })).toBeInTheDocument();

    pins.mockRejectedValue(new Error('offline') as never);
    await act(() => client.refetchQueries({ queryKey: UseDashboardGetPinsKeyFn() }));

    expect(screen.getByRole('link', { name: /Projects/ })).toBeInTheDocument();
    expect(screen.queryByText('Could not load your dashboard')).toBeNull();
  });

  it('waits for the plugins before calling a page inaccessible', async () => {
    state.pinnable = { pages: [], titleOf: () => undefined, isHidden: () => false, isReady: false };
    getPins().mockResolvedValue(sdkResult([page('/plugin-report')]));
    renderAt('/dashboard', <DashboardPage />);

    expect(await screen.findByText('/plugin-report')).toBeInTheDocument();
    expect(screen.queryByText('No longer accessible')).toBeNull();
  });

  it('shows a resource with its status, session controls and a link to its page', async () => {
    getPins().mockResolvedValue(
      sdkResult([{ itemType: DashboardPinItemType.RESOURCE, itemId: '5', resourceName: 'Lathe' }]),
    );
    vi.mocked(sdk.getOneResourceById).mockResolvedValue(sdkResult({ id: 5, name: 'Lathe' }));
    vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage: null }));
    renderAt('/dashboard', <DashboardPage />);

    const card = (await screen.findByRole('heading', { name: 'Lathe' })).closest('[data-cy="dashboard-card"]');
    expect(within(card as HTMLElement).getByText('Status 5')).toBeInTheDocument();
    expect(await within(card as HTMLElement).findByText('Session controls 5')).toBeInTheDocument();
    // The header links to the resource; there is no second "Open" link.
    expect(within(card as HTMLElement).getByRole('link', { name: 'Lathe' })).toHaveAttribute('href', '/resources/5');
    expect(within(card as HTMLElement).getAllByRole('link')).toHaveLength(1);
  });
});

it('links the tile of a saved view, by its name, to the statistics with that view', async () => {
  const statistics = { path: '/statistics', title: 'Statistics', icon: null, galleryGroup: 'other' };
  state.pinnable = { ...state.pinnable, pages: [statistics] };
  getPins().mockResolvedValue(
    sdkResult([{ itemType: DashboardPinItemType.STATISTICS_VIEW, itemId: '4', viewName: 'Laser' }]),
  );
  renderAt('/dashboard', <DashboardPage />);

  expect(await screen.findByRole('link', { name: 'Laser' })).toHaveAttribute('href', '/statistics?view=4');
});

it('tells the user when a pinned resource cannot be loaded', async () => {
  getPins().mockResolvedValue(
    sdkResult([{ itemType: DashboardPinItemType.RESOURCE, itemId: '5', resourceName: 'Lathe' }]),
  );
  vi.mocked(sdk.getOneResourceById).mockRejectedValue(new Error('gone') as never);
  vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage: null }));
  renderAt('/dashboard', <DashboardPage />);

  expect(await screen.findByText('This resource could not be loaded.')).toBeInTheDocument();
});

describe('DashboardPinToggle', () => {
  function renderToggle(item = page('/projects')) {
    return render(
      <QueryClientProvider client={client}>
        <DashboardPinToggle item={item} />
      </QueryClientProvider>,
    );
  }

  it('stays disabled until the pins have loaded', async () => {
    getPins().mockRejectedValue(new Error('offline') as never);
    renderToggle();

    const toggle = screen.getByRole('button', { name: 'Pin to dashboard' });
    expect(toggle).toBeDisabled();
    await waitFor(() => expect(sdk.dashboardGetPins).toHaveBeenCalled());
    expect(toggle).toBeDisabled();
  });

  it('pins and unpins the page', async () => {
    getPins().mockResolvedValue(sdkResult([]));
    const update = updatePins()
      .mockResolvedValueOnce(sdkResult([page('/projects')]))
      .mockResolvedValueOnce(sdkResult([]));
    renderToggle();

    const toggle = await screen.findByRole('button', { name: 'Pin to dashboard' });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);

    const pinned = await screen.findByRole('button', { name: 'Unpin from dashboard' });
    expect(pinned).toHaveAttribute('aria-pressed', 'true');
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { kind: 'add', item: page('/projects') } }),
    );
    await waitFor(() => expect(pinned).toBeEnabled());
    await userEvent.click(pinned);

    expect(await screen.findByRole('button', { name: 'Pin to dashboard' })).toBeInTheDocument();
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { kind: 'remove', item: page('/projects') } }),
    );
  });

  it('says that it pins the open view of the statistics', async () => {
    const view = { itemType: DashboardPinItemType.STATISTICS_VIEW, itemId: '4' } as DashboardPinDto;
    getPins().mockResolvedValue(sdkResult([]));
    const update = updatePins().mockResolvedValue(sdkResult([view]));
    renderToggle(view);

    const toggle = await screen.findByRole('button', { name: 'Pin this view to the dashboard' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    expect(await screen.findByRole('button', { name: 'Unpin this view from the dashboard' })).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ body: { kind: 'add', item: view } }));
  });

  it('tells the user when the pin could not be saved', async () => {
    getPins().mockResolvedValue(sdkResult([]));
    updatePins().mockRejectedValue(new Error('offline') as never);
    renderToggle();

    const toggle = await screen.findByRole('button', { name: 'Pin to dashboard' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    await waitFor(() =>
      expect(state.toastError).toHaveBeenCalledWith({ title: 'Your dashboard could not be saved. Please try again.' }),
    );
  });
});

describe('DashboardPinHeaderAccessory', () => {
  function renderHeaderAt(path: string, header: React.ReactNode = <PageHeader title="Page" />) {
    getPins().mockResolvedValue(sdkResult([]));
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <PageHeaderAccessoryProvider accessory={DashboardPinHeaderAccessory}>
            <Routes>
              <Route
                path="*"
                element={
                  <>
                    {header}
                    <PageHeader title="Section" noMargin />
                  </>
                }
              />
            </Routes>
          </PageHeaderAccessoryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('offers one pin toggle on a pinnable page', async () => {
    renderHeaderAt('/projects');
    expect(await screen.findAllByRole('button', { name: 'Pin to dashboard' })).toHaveLength(1);
  });

  it('offers no pin toggle to visitors who are not signed in', () => {
    state.isAuthenticated = false;
    renderHeaderAt('/projects');
    expect(screen.getByRole('heading', { name: 'Page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pin to dashboard' })).toBeNull();
  });

  it.each(['/dashboard', '/', '/kiosk/companion', '/projects/4'])('offers no pin toggle on %s', async (path) => {
    renderHeaderAt(path);
    expect(await screen.findByRole('heading', { name: 'Page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pin to dashboard' })).toBeNull();
    expect(sdk.dashboardGetPins).not.toHaveBeenCalled();
  });

  it('pins the resource of a resource page', async () => {
    const update = updatePins().mockResolvedValue(sdkResult([]));
    renderHeaderAt(
      '/resources/5/history',
      <DashboardPinTargetContext.Provider value={resourcePinTarget(5)}>
        <PageHeader title="Lathe" noMargin />
      </DashboardPinTargetContext.Provider>,
    );

    const toggle = await screen.findByRole('button', { name: 'Pin to dashboard' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ body: { kind: 'add', item: { itemType: 'resource', itemId: '5' } } }),
    );
  });
});

describe('usePinReorder', () => {
  const stored = [page('/a'), page('/b'), page('/c')];
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const cached = () => client.getQueryData<DashboardPinDto[]>(UseDashboardGetPinsKeyFn());

  it('shows the new order at once and saves it as a move', async () => {
    client.setQueryData(UseDashboardGetPinsKeyFn(), stored);
    const update = updatePins().mockResolvedValue(sdkResult([page('/c'), page('/a'), page('/b')]));
    const { result } = renderHook(() => usePinReorder(stored), { wrapper });

    act(() => result.current('page:/c', 'page:/a'));

    expect(cached()).toEqual([page('/c'), page('/a'), page('/b')]);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ body: { kind: 'move', item: page('/c'), before: page('/a') } }),
      ),
    );
  });

  it('moves a card down before the card that follows its new place', async () => {
    client.setQueryData(UseDashboardGetPinsKeyFn(), stored);
    const update = updatePins().mockResolvedValue(sdkResult([page('/b'), page('/a'), page('/c')]));
    const { result } = renderHook(() => usePinReorder(stored), { wrapper });

    act(() => result.current('page:/a', 'page:/b'));

    expect(cached()).toEqual([page('/b'), page('/a'), page('/c')]);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ body: { kind: 'move', item: page('/a'), before: page('/c') } }),
      ),
    );
  });

  it('moves to the end without a before item', async () => {
    const update = updatePins().mockResolvedValue(sdkResult([page('/b'), page('/c'), page('/a')]));
    const { result } = renderHook(() => usePinReorder(stored), { wrapper });

    act(() => result.current('page:/a', 'page:/c'));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(expect.objectContaining({ body: { kind: 'move', item: page('/a') } })),
    );
  });

  it('brings back the stored order and tells the user when saving fails', async () => {
    client.setQueryData(UseDashboardGetPinsKeyFn(), stored);
    getPins().mockResolvedValue(sdkResult(stored));
    updatePins().mockRejectedValue(new Error('offline') as never);
    // An active observer, as on the dashboard, so the invalidated list is fetched again.
    renderHook(() => useDashboardPins(), { wrapper });
    const { result } = renderHook(() => usePinReorder(stored), { wrapper });

    act(() => result.current('page:/c', 'page:/a'));
    expect(cached()?.[0]).toEqual(page('/c'));

    await waitFor(() =>
      expect(state.toastError).toHaveBeenCalledWith({
        title: 'The new order could not be saved. Your dashboard shows the saved order again.',
      }),
    );
    await waitFor(() => expect(cached()).toEqual(stored));
  });
});

describe('useDragAccessibility', () => {
  it('names cards by their titles, not by their internal ids', () => {
    const titles: Record<string, string> = { 'page:/projects': 'Projects', 'resource:1': 'Lathe' };
    const { result } = renderHook(() => useDragAccessibility((id) => titles[String(id)]));
    const { announcements, screenReaderInstructions } = result.current;
    const card = (id: string) => ({
      id,
      data: { current: undefined },
      rect: { current: { initial: null, translated: null } },
    });
    const active = card('page:/projects');
    const over = { ...card('resource:1'), disabled: false };

    expect(screenReaderInstructions?.draggable).toMatch(/^To pick up a card/);
    expect(announcements?.onDragStart({ active } as never)).toBe('Picked up Projects.');
    expect(announcements?.onDragOver({ active, over } as never)).toBe('Projects was moved over Lathe.');
    expect(announcements?.onDragEnd({ active, over } as never)).toBe('Projects was dropped in the place of Lathe.');
    expect(announcements?.onDragCancel({ active, over: null } as never)).toBe('Moving Projects was cancelled.');
  });
});
