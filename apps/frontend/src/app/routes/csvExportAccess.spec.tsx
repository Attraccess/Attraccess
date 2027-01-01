import '@testing-library/jest-dom/vitest';
import { useMemo } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { Providers } from '@attraccess/ui';

vi.mock('../changelog/ChangelogPage', () => ({ default: () => <div>changelog</div> }));
// The bell reads the notification centre; these tests are about the sidebar entries.
vi.mock('../notifications/centre/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('../../components/SystemAlertBanner/SystemAlertIcon', () => ({ SystemAlertIcon: () => null }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useGetLicenseInformation: () => ({ data: { valid: true, modules: ['billing'] } }),
  useMessagingGetUnreadCount: () => ({ data: { total: 0 } }),
}));

const { useAuth } = await import('../../hooks/useAuth');
const { useAllRoutes } = await import('./index');
const { useRoutesWithAuthElements } = await import('../app');
const { Sidebar } = await import('../layout/sidebar/index');

const CSV_EXPORT_PATHS = [
  '/csv-export',
  '/csv-export/resource-usage-hours',
  '/csv-export/resource-hours-summary',
  '/csv-export/billing-transactions',
];

function mockOperator(granted: string[]) {
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 1, username: 'operator' },
    isAuthenticated: true,
    hasPermission: (permission: string) => granted.includes(permission),
    hasPermissionKey: (permission: string) => granted.includes(permission),
  } as unknown as ReturnType<typeof useAuth>);
}

function RouterHarness({ path }: { path: string }) {
  const allRoutes = useAllRoutes();
  const routes = useMemo(
    () =>
      allRoutes
        .filter((route) => route.path === path)
        .map((route) => ({ ...route, element: <div data-cy="page-content" /> }) as RouteConfig),
    [allRoutes, path],
  );
  return <Routes>{useRoutesWithAuthElements(routes)}</Routes>;
}

const byCy = (value: string) => document.querySelector(`[data-cy="${value}"]`);

function openRoute(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <RouterHarness path={path} />
    </MemoryRouter>,
  );
}

function renderSidebar() {
  render(
    <MemoryRouter initialEntries={['/resources']}>
      <Providers>
        <Sidebar isCollapsed={false} toggleCollapsed={vi.fn()} />
      </Providers>
    </MemoryRouter>,
  );
}

describe('CSV export access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockImplementation((media: string) => ({
      matches: true,
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  describe.each(CSV_EXPORT_PATHS)('%s', (path) => {
    it('opens with resources.reports.export', () => {
      mockOperator(['resources.reports.export']);
      openRoute(path);

      expect(byCy('page-content')).toBeInTheDocument();
    });

    it.each([[['billing.manage']], [['billing.read', 'billing.manage']], [['resources.update']]])(
      'is denied for %j',
      (held) => {
        mockOperator(held);
        openRoute(path);

        expect(byCy('access-denied-go-home-button')).toBeInTheDocument();
        expect(byCy('page-content')).toBeNull();
      },
    );
  });

  it('leaves the Statistics page, which leads to the export, open to every signed-in user', () => {
    mockOperator([]);
    openRoute('/statistics');

    expect(byCy('page-content')).toBeInTheDocument();
  });

  // The export opens from the header of the Statistics page.
  it('has no sidebar entry', () => {
    mockOperator(['resources.reports.export']);
    renderSidebar();

    expect(byCy('sidebar-nav-statistics')).toHaveAttribute('href', '/statistics');
    expect(byCy('sidebar-nav-csv-export')).toBeNull();
  });
});
