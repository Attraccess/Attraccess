import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemPermission } from '@attraccess/shared';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';

// The changelog page reads CHANGELOG.md from the repo root with `?raw`, which lives outside the
// frontend's vite root and is therefore unreadable here. Nothing in this spec touches it.
vi.mock('../changelog/ChangelogPage', () => ({ default: () => <div>changelog</div> }));

// The real shell opens websockets and live-update subscriptions on mount. What matters here is only
// that the catch-all renders *inside* it — a stand-in with the same <main> proves that.
vi.mock('../layout/layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div>
      <aside data-cy="app-shell-sidebar" />
      <main>{children}</main>
    </div>
  ),
}));

vi.mock('../unauthorized/unauthorized', () => ({
  Unauthorized: () => <div data-cy="unauthorized" />,
}));

const state = vi.hoisted(() => ({ disabledModules: [] as string[] }));

vi.mock('../../hooks/useAuth', () => ({ useAuth: vi.fn() }));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useGetLicenseInformation: () => ({ data: { valid: true, modules: [], disabledModules: state.disabledModules } }),
  useMessagingGetUnreadCount: () => ({ data: { total: 0 } }),
  useGetOneUserById: () => ({ data: undefined }),
  useGetAllSsoProviders: () => ({ data: [] }),
  useListRoles: () => ({ data: [] }),
  useListPermissions: () => ({ data: [] }),
  useGetUserRoleAssignments: () => ({ data: [] }),
}));

const { useAuth } = await import('../../hooks/useAuth');
const { AppRoutes } = await import('../app');
const { default: usePluginState } = await import('../plugins/plugin.state');

function mockOperator(granted: SystemPermission[]) {
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 1, username: 'operator' },
    isAuthenticated: true,
    hasPermission: (permission: SystemPermission) => granted.includes(permission),
    hasPermissionKey: (permission: string) => (granted as string[]).includes(permission),
  } as unknown as ReturnType<typeof useAuth>);
}

function renderAt(path: string, effectivePermissions: SystemPermission[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(UseGetCurrentKeyFn(), { id: 1, effectivePermissions });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The shell tags its elements with `data-cy`, not `data-testid`. */
function byCy(value: string) {
  return document.querySelector(`[data-cy="${value}"]`);
}

describe('not-found route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.disabledModules = [];
    mockOperator(['system.settings.manage', 'users.read']);
    usePluginState.setState({ isInitialized: true });
  });

  // A public plugin page opened straight from its link is unknown until plugins have loaded.
  it('shows a loading state instead of not-found while plugins are still loading', () => {
    usePluginState.setState({ isInitialized: false });

    renderAt('/status-wall/some-token');

    expect(byCy('plugins-loading')).toBeInTheDocument();
    expect(byCy('not-found')).toBeNull();
  });

  // ATT-866 deleted twelve admin routes on a "move, don't redirect" decision. Without a catch-all
  // those paths matched nothing and the whole document — shell included — came up blank.
  it.each(['/monitoring', '/emails', '/messages/settings', '/plugins', '/sso/providers'])(
    'renders the not-found page inside the app shell for the removed %s',
    (path) => {
      renderAt(path);

      expect(byCy('not-found')).toBeInTheDocument();
      expect(document.querySelector('main')).not.toBeNull();
      expect(byCy('app-shell-sidebar')).toBeInTheDocument();
    },
  );

  describe('below the path of a switched-off plugin module', () => {
    beforeEach(() => {
      state.disabledModules = ['reservations'];
    });

    it('tells those who may switch it on', () => {
      renderAt('/reservations/manage', ['system.settings.manage']);

      expect(byCy('reservations-not-licensed')).toHaveTextContent('Reservations');
      expect(byCy('not-found')).toBeNull();
      expect(byCy('app-shell-sidebar')).toBeInTheDocument();
    });

    it('is not found for everyone else', () => {
      renderAt('/reservations/manage');

      expect(byCy('not-found')).toBeInTheDocument();
      expect(byCy('reservations-not-licensed')).toBeNull();
    });

    it('is not found for an unknown path of no module, nor for a module that is only not licensed', () => {
      renderAt('/resourcez', ['system.settings.manage']);
      expect(byCy('not-found')).toBeInTheDocument();
      cleanup();

      renderAt('/wago', ['system.settings.manage']);
      expect(byCy('not-found')).toBeInTheDocument();
    });
  });

  // `/users/security` still matches `/users/:id`, which used to render a detail page for a user that
  // cannot exist — heading `(ID: )`, empty body. A non-numeric segment is not a user.
  it('renders not-found for /users/security rather than a user detail page', () => {
    renderAt('/users/security');

    expect(byCy('not-found')).toBeInTheDocument();
    expect(screen.queryByText(/ID:/)).not.toBeInTheDocument();
  });

  it('still renders the user detail page for a numeric id', () => {
    renderAt('/users/42');

    expect(byCy('not-found')).toBeNull();
  });

  it('renders not-found with a login action to a logged-out visitor on an unknown path', () => {
    vi.mocked(useAuth).mockReturnValue({
      user: null,
      isAuthenticated: false,
      hasPermission: () => false,
      hasPermissionKey: () => false,
    } as unknown as ReturnType<typeof useAuth>);

    renderAt('/resourcez');

    expect(byCy('not-found')).toBeInTheDocument();
    expect(byCy('not-found-login-button')).toBeInTheDocument();
    expect(byCy('not-found-go-home-button')).toBeNull();
  });

  it('still renders login for a logged-out visitor on a known protected path', () => {
    vi.mocked(useAuth).mockReturnValue({
      user: null,
      isAuthenticated: false,
      hasPermission: () => false,
      hasPermissionKey: () => false,
    } as unknown as ReturnType<typeof useAuth>);

    renderAt('/resources');

    expect(byCy('unauthorized')).toBeInTheDocument();
    expect(byCy('not-found')).toBeNull();
  });
});
