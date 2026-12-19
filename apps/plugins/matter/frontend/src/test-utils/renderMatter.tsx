// Mounts the Matter plugin the way the host does: its redirect routes, the Settings page with its section, the add page and
// a device page that stacks the device UI (sections, then every tab), under a router, with a live client.
import { PluginLiveUpdatesProvider } from '@attraccess/plugins-frontend-sdk';
import { act, render } from '@testing-library/react';
import { RouterProvider } from '@heroui/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode, type RefObject } from 'react';
import {
  MemoryRouter,
  Route,
  useParams,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  type NavigateFunction,
} from 'react-router-dom';
import { MatterAdminSettings } from '../admin/MatterAdminSettings';
import { AddMatterDevice } from '../deviceui/AddMatterDevice';
import { matterDeviceUi } from '../deviceui/matterDeviceUi';
import { MatterRedirect } from '../MatterRedirect';
import { MATTER_REDIRECTS, matterDevicePath } from '../matterPaths';
import { setMatterAuthData } from '../permissions';
import { createFakeLiveClient } from './liveClient';
import { createTestQueryClient } from './queryClient';

export const signIn = (...effectivePermissions: string[]) =>
  act(() => setMatterAuthData({ authToken: '', user: {} as never, effectivePermissions }));

export const ALL_KEYS = [
  'matter.devices.read',
  'matter.devices.manage',
  'matter.devices.commission',
  'matter.devices.command-direct',
  'thread.network.read',
  'thread.network.manage',
];

/** The current path, and in `data-navigation` how the router got there (PUSH, REPLACE or POP). */
function Where({ navigateRef }: Readonly<{ navigateRef: RefObject<NavigateFunction | null> }>) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate, navigateRef]);
  return (
    <output data-cy="location" data-navigation={navigationType}>
      {location.pathname + location.search}
    </output>
  );
}

/** The host's device page, as far as the plugin is concerned: the sections and every tab, one below the other. */
function DevicePage() {
  const { nodeId = '' } = useParams<{ nodeId: string }>();
  const ui = matterDeviceUi('en');
  const device = {
    provider: 'matter',
    id: nodeId,
    name: 'Lamp',
    type: 'other',
    model: null,
    removable: true,
    renamable: true,
    health: { state: 'reachable', reason: null, since: null },
  };
  return (
    <div data-cy="host-device-page">
      {ui.sections?.map((section) => (
        <section key={section.key}>{section.render({ deviceId: nodeId, device, onSaved: () => undefined })}</section>
      ))}
      {ui.tabs?.map((tab) => (
        <section key={tab.key} data-cy={`host-tab-${tab.key}`}>
          {tab.render({ deviceId: nodeId, device })}
        </section>
      ))}
    </div>
  );
}

/** The host's HeroUI `RouterProvider`: react-aria links, such as a table row's, navigate the router through it. */
function HostRouterProvider({ children }: Readonly<{ children: ReactNode }>) {
  const navigate = useNavigate();
  return <RouterProvider navigate={navigate}>{children}</RouterProvider>;
}

function AddPage() {
  const navigate = useNavigate();
  return (
    <AddMatterDevice onAdded={(nodeId) => navigate(matterDevicePath(nodeId))} onCancel={() => navigate('/devices')} />
  );
}

/**
 * Renders the plugin at `path`: the old `/matter/...` addresses redirect as in the host, `/settings`, `/devices/matter/:id`
 * and `/devices/new/matter` show the plugin's pieces (the add page's Cancel leads to `/devices`), anything else only
 * the location. With `before`, the history already holds that entry below `path`, so a test can tell a
 * replace (back leaves the page) from a push (back returns to `path`). `back()` and `forward()` are the browser's
 * buttons. With `queryClient`, the page starts with that cache (e.g. from an earlier render: a visit again).
 */
export function renderMatter(path: string, options: { before?: string; queryClient?: QueryClient } = {}) {
  const live = createFakeLiveClient();
  const queryClient = options.queryClient ?? createTestQueryClient();
  const navigateRef: RefObject<NavigateFunction | null> = { current: null };
  const entries = options.before ? [options.before, path] : [path];
  const view = render(
    <QueryClientProvider client={queryClient}>
      <PluginLiveUpdatesProvider client={live.client}>
        <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
          <Where navigateRef={navigateRef} />
          <HostRouterProvider>
            <Routes>
              {MATTER_REDIRECTS.map(({ path: route, to }) => (
                <Route key={route} path={route} element={<MatterRedirect to={to} />} />
              ))}
              <Route path="/settings" element={<MatterAdminSettings />} />
              <Route path="/devices/matter/:nodeId" element={<DevicePage />} />
              <Route path="/devices/new/matter" element={<AddPage />} />
              <Route path="*" element={null} />
            </Routes>
          </HostRouterProvider>
        </MemoryRouter>
      </PluginLiveUpdatesProvider>
    </QueryClientProvider>,
  );
  const back = () => act(() => void navigateRef.current?.(-1));
  const forward = () => act(() => void navigateRef.current?.(1));
  return { ...view, live, queryClient, back, forward };
}
