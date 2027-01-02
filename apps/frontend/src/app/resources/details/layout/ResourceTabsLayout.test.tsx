import { ComponentProps, ReactNode, useContext, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceTabsLayout } from './ResourceTabsLayout';
import { createMockResource } from '../../../../test-utils/fixtures';
import { ResourceQrCode } from '../qrcode';
import { LinkStartContext } from '../../usage/hooks/LinkStartContext';
import { ApiError } from '@attraccess/react-query-client';
const state = vi.hoisted(() => ({
  update: true,
  canDelete: true,
  canReport: false,
  linkStarting: false,
  resource: undefined as unknown,
  loading: false,
  cachedLists: [] as unknown[],
  error: undefined as Error | undefined,
  remove: vi.fn(),
  success: vi.fn(),
  showError: vi.fn(),
  invalidate: vi.fn(),
  qr: vi.fn(),
  pin: vi.fn(),
  refetch: vi.fn(),
  fetching: false,
  queryOptions: undefined as undefined | { refetchInterval?: (query: { state: { error: unknown } }) => number | false },
}));
vi.mock('../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1 },
    hasPermission: (permission: string) =>
      (state.update && permission === 'resources.update') ||
      (state.canDelete && permission === 'resources.delete') ||
      (state.canReport && permission === 'resources.reports.export'),
  }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.showError }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, getQueriesData: () => state.cachedLists }),
}));
// The toaster has its own tests; it only listens to the live topic.
vi.mock('../ReleaseDeniedToaster', () => ({ ReleaseDeniedToaster: () => null }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useGetOneResourceById: (_options: unknown, _key: unknown, queryOptions: typeof state.queryOptions) => {
    state.queryOptions = queryOptions;
    return {
      data: state.resource,
      isPending: state.loading,
      error: state.error,
      isFetching: state.fetching,
      refetch: state.refetch,
    };
  },
  useDeleteOneResource: () => ({ mutateAsync: state.remove }),
  useGetAllResourcesKey: 'resources',
  useResourceIntroducersIsIntroducer: () => ({ data: { isIntroducer: false } }),
  useCanManageMaintenance: () => ({ data: { canManage: state.update } }),
}));
// The section model has its own tests; the layout only frames it.
vi.mock('../overview/model/OverviewSectionsProvider', () => ({
  OverviewSectionsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../overview/model/useOverviewSections', () => ({ useOverviewSections: () => ({ isPhone: false }) }));
vi.mock('../overview/components/StatusChip', () => ({ StatusChip: () => null }));
vi.mock('../overview/components/StatusDetail', () => ({ StatusDetail: () => null }));
vi.mock('../overview/components/FactsLine', () => ({ FactsLine: () => null }));
vi.mock('../overview/components/NeedsAttentionButton', () => ({ NeedsAttentionButton: () => null }));
vi.mock('./useResourcePinAction', () => ({
  useResourcePinAction: () => ({ key: 'pin', label: 'Pin', onPress: state.pin }),
}));
vi.mock('../useQrCodeAction', () => ({
  // The dialog of the link keeps the resource it was opened for, as the real one keeps its pending start.
  useQrCodeAction: ({ resourceId }: { resourceId: number }) => {
    const [linked] = useState(resourceId);
    return { confirmationDialog: <p>Link of {linked}</p>, isStarting: state.linkStarting };
  },
}));
vi.mock('../health-state', () => ({ ResourceHealthWarning: () => null }));
vi.mock('../qrcode', () => ({
  ResourceQrCode: ({ renderTrigger }: ComponentProps<typeof ResourceQrCode>) => renderTrigger?.(state.qr),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.update = true;
  state.canDelete = true;
  state.canReport = false;
  state.linkStarting = false;
  state.resource = createMockResource({ id: 7, name: 'Printer' });
  state.loading = false;
  state.cachedLists = [];
  state.error = undefined;
  state.fetching = false;
  state.remove.mockResolvedValue(undefined);
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
});
afterEach(cleanup);
function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
function mount(path = '/resources/7') {
  return render(tree(path));
}
function tree(path = '/resources/7') {
  return (
    <MemoryRouter initialEntries={[path]}>
      <Location />
      <Routes>
        <Route path="/resources/:id/settings" element={<p>Resource settings</p>} />
        <Route path="/resources/:id/*" element={<ResourceTabsLayout />}>
          <Route path="*" element={<p>Resource content</p>} />
        </Route>
        <Route path="/resources" element={<p>Resource list</p>} />
      </Routes>
    </MemoryRouter>
  );
}
async function action(label: string) {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: label }));
}
it('keeps nested tabs selected and supports tab and compact-picker navigation', async () => {
  mount('/resources/7/history/11');
  expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Resource content')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'History' }));
  expect(screen.getByRole('status')).toHaveTextContent('/resources/7/history');
  fireEvent.click(screen.getByRole('button', { name: /History/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Overview' }));
  expect(screen.getByRole('status')).toHaveTextContent('/resources/7');
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
});
it('navigates to the settings tab', () => {
  mount();
  fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
  expect(screen.getByRole('status')).toHaveTextContent('/resources/7/settings');
});
it('pins, opens QR actions and confirms resource deletion with cache refresh', async () => {
  mount();
  await action('Pin');
  expect(state.pin).toHaveBeenCalledOnce();
  await action('QR Code');
  expect(state.qr).toHaveBeenCalledOnce();
  await action('Delete');
  expect(state.remove).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(state.remove).toHaveBeenCalledWith({ path: { id: 7 } }));
  expect(await screen.findByText('Resource list')).toBeTruthy();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resources'] });
  expect(state.success).toHaveBeenCalledWith({
    title: 'Resource deleted',
    description: 'Printer has been deleted.',
  });
});
it('opens the statistics of the resource with the permission to see those of others', async () => {
  state.canReport = true;
  mount();
  await action('Statistics');
  expect(screen.getByRole('status').textContent).toBe('/statistics?resources=7');
});
it('limits ordinary viewers to overview and history and hides management actions', () => {
  state.update = false;
  state.canDelete = false;
  state.resource = createMockResource({ id: 7, name: 'Printer', imageFilename: null });
  mount();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'History']);
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Pin']);
});
it('hides deletion from an editor without delete permission', async () => {
  state.canDelete = false;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: 'QR Code' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
});
it('shows deletion to a user with delete permission without exposing settings', async () => {
  state.update = false;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'QR Code' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Settings' })).toBeNull();
});
it('redirects invalid ids and offers recovery from missing resources', () => {
  let view = mount('/resources/invalid');
  expect(screen.getByText('Resource list')).toBeTruthy();
  view.unmount();
  state.resource = undefined;
  view = mount();
  fireEvent.click(screen.getByRole('button', { name: /Back to resources/i }));
  expect(screen.getByText('Resource list')).toBeTruthy();
  view.unmount();
  state.loading = true;
  mount();
  expect(document.querySelector('[data-cy="resource-details-loading-skeleton"]')).toBeTruthy();
  expect(screen.queryByText('Resource content')).toBeNull();
});
it('shows the not-found page, not the cached machine, once the machine answers 404 (ATT-843)', () => {
  // The machine was read before; the refetch after it became hidden answers 404 while the cache still holds it.
  state.resource = createMockResource({ id: 7, name: 'Hidden lathe', description: 'Secret notes' });
  state.error = new ApiError(
    { method: 'GET', url: '/api/resources/7' },
    { url: '/api/resources/7', ok: false, status: 404, statusText: 'Not Found', body: undefined },
    'Not Found',
  );
  mount();
  expect(screen.getByRole('heading', { name: 'Resource not found' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Back to resources/i })).toBeTruthy();
  expect(screen.queryByText('Hidden lathe')).toBeNull();
  expect(screen.queryByText('Secret notes')).toBeNull();
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByText('Resource content')).toBeNull();
});
const apiError = (status: number) =>
  new ApiError(
    { method: 'GET', url: '/api/resources/7' },
    { url: '/api/resources/7', ok: false, status, statusText: String(status), body: undefined },
    String(status),
  );
it.each([
  { kind: 'a network failure', error: new TypeError('Failed to fetch') },
  { kind: 'a 503', error: apiError(503) },
])('reports $kind as a load error with retry, not as a missing resource (ATT-1333)', ({ error }) => {
  state.resource = undefined;
  state.error = error;
  mount();
  expect(screen.getByText('Could not load this resource')).toBeTruthy();
  expect(screen.queryByText('Resource not found')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: /Back to resources/i }));
  expect(screen.getByText('Resource list')).toBeTruthy();
});
it.each([404, 403])('still reports a %i as a missing resource', (status) => {
  state.resource = undefined;
  state.error = apiError(status);
  mount();
  expect(screen.getByRole('heading', { name: 'Resource not found' })).toBeTruthy();
  expect(screen.queryByText('Could not load this resource')).toBeNull();
});
it('keeps the load error, with Retry busy, while a poll or retry runs (ATT-1333)', () => {
  state.resource = undefined;
  state.error = new TypeError('Failed to fetch');
  const view = mount();
  // TanStack Query puts a query without data back to pending and clears its error while it refetches.
  state.error = undefined;
  state.loading = true;
  state.fetching = true;
  view.rerender(tree());
  expect(screen.getByText('Could not load this resource')).toBeTruthy();
  expect(document.querySelector('[data-cy="resource-details-loading-skeleton"]')).toBeNull();
  expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
});
it('keeps "Resource not found" while a 404 resource is fetched again', () => {
  state.resource = undefined;
  state.error = apiError(404);
  const view = mount();
  state.error = undefined;
  state.loading = true;
  state.fetching = true;
  view.rerender(tree());
  expect(screen.getByRole('heading', { name: 'Resource not found' })).toBeTruthy();
  expect(screen.queryByText('Could not load this resource')).toBeNull();
});
it('shows the skeleton, not "Resource not found", while an offline browser holds the first load (ATT-1333)', () => {
  // Offline, TanStack Query pauses the query: pending, not fetching, no error.
  state.resource = undefined;
  state.loading = true;
  state.fetching = false;
  mount();
  expect(document.querySelector('[data-cy="resource-details-loading-skeleton"]')).toBeTruthy();
  expect(screen.queryByText('Resource not found')).toBeNull();
});
it('keeps the loaded page when a background refetch fails', () => {
  state.error = new TypeError('Failed to fetch');
  mount();
  expect(screen.getByText('Printer')).toBeTruthy();
  expect(screen.getByText('Resource content')).toBeTruthy();
  expect(screen.queryByText('Could not load this resource')).toBeNull();
  expect(screen.queryByText('Resource not found')).toBeNull();
});
it('polls only while the resource fails for a reason other than 404 or 403', () => {
  mount();
  const interval = state.queryOptions?.refetchInterval;
  if (!interval) throw new Error('The resource query sets no refetchInterval');
  expect(interval({ state: { error: null } })).toBe(false);
  expect(interval({ state: { error: apiError(404) } })).toBe(false);
  expect(interval({ state: { error: apiError(403) } })).toBe(false);
  expect(interval({ state: { error: new TypeError('Failed to fetch') } })).toBe(10_000);
  expect(interval({ state: { error: apiError(502) } })).toBe(10_000);
});
it('shows the header from a cached list page while the resource loads, without a spinner', () => {
  state.resource = undefined;
  state.loading = true;
  state.cachedLists = [[['resources'], { data: [createMockResource({ id: 7, name: 'Cached printer' })] }]];
  mount();
  expect(document.querySelector('[data-cy="resource-details-loading-skeleton"]')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Cached printer' })).toBeTruthy();
  expect(document.querySelector('[data-cy="resource-details-header-skeleton"]')).toBeNull();
  expect(screen.queryByText('Resource content')).toBeNull();
});
it('shows a header skeleton when no cached list knows the resource, then fades the content in', () => {
  state.resource = undefined;
  state.loading = true;
  const view = mount();
  expect(document.querySelector('[data-cy="resource-details-header-skeleton"]')).toBeTruthy();
  expect(screen.queryByRole('heading')).toBeNull();
  state.resource = createMockResource({ id: 7, name: 'Printer' });
  state.loading = false;
  view.rerender(tree());
  expect(document.querySelector('[data-cy="resource-details-loading-skeleton"]')).toBeNull();
  expect(document.querySelector('.motion-fade-in')).toBeTruthy();
});
it('does not fade in a page that was cached and never showed a skeleton', () => {
  mount();
  expect(document.querySelector('.motion-fade-in')).toBeNull();
});

function LinkStart() {
  return <p>{useContext(LinkStartContext) ? 'Link is starting' : 'No link start'}</p>;
}
it.each([
  [true, 'Link is starting'],
  [false, 'No link start'],
])('tells the page whether its QR link starts the resource: %s', (linkStarting, text) => {
  state.linkStarting = linkStarting;
  render(
    <MemoryRouter initialEntries={['/resources/7']}>
      <Routes>
        <Route path="/resources/:id/*" element={<ResourceTabsLayout />}>
          <Route path="*" element={<LinkStart />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText(text)).toBeTruthy();
});
it('does not carry the QR start of one resource over to the next one opened', () => {
  render(
    <MemoryRouter initialEntries={['/resources/7']}>
      <Link to="/resources/8">Next resource</Link>
      <Routes>
        <Route path="/resources/:id/*" element={<ResourceTabsLayout />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText('Link of 7')).toBeTruthy();
  fireEvent.click(screen.getByText('Next resource'));
  expect(screen.getByText('Link of 8')).toBeTruthy();
});
