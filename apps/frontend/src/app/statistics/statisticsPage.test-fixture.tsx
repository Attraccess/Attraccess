// The page, its figures and the ways the statistics page specs use it
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useContext, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { RouterProvider } from '@heroui/react';
import type { UsageStatisticsDto } from '@attraccess/react-query-client';
import { DashboardPinTargetContext } from '../dashboard/pinTarget';
import { PageHeaderAccessoryProvider } from '@attraccess/plugins-frontend-ui';
import { StatisticsPage } from './StatisticsPage';
import { state } from './statisticsPage.test-mocks';

export const user = (id: number, firstName: string) => ({ id, username: `user${id}`, firstName, lastName: null });
export const figures: UsageStatisticsDto = {
  summary: {
    sessions: 5,
    minutes: 3000,
    activeMembers: 2,
    resourcesUsed: 1,
    activeDays: 3,
    longestSessionMinutes: 2400,
    newcomers: 1,
    introductions: 2,
    supervisedSessions: 0,
    maintenances: 0,
    previous: { sessions: 1, minutes: 60, activeMembers: 1 },
  },
  members: [
    { user: user(7, 'Ada'), sessions: 1, minutes: 2400, activeDays: 1, resourcesUsed: 1, longestSessionMinutes: 2400 },
    { user: user(8, 'Grace'), sessions: 4, minutes: 600, activeDays: 4, resourcesUsed: 1, longestSessionMinutes: 200 },
  ],
  helpers: [{ user: user(8, 'Grace'), introductions: 2, supervisedSessions: 0, maintenances: 0 }],
  longestSessions: [
    { user: user(7, 'Ada'), resourceId: 4, resourceName: 'Prusa', startTime: '2026-03-01T10:00:00Z', minutes: 2400 },
  ],
  resources: [
    { resourceId: 4, resourceName: 'Prusa', sessions: 5, minutes: 3000, members: 2, longestSessionMinutes: 2400 },
  ],
  months: [],
  weekdayHours: [{ weekday: 7, hour: 10, sessions: 5 }],
  community: null,
};
export const comparison = {
  activeMembersAtLeast: 20,
  medianSessions: 5,
  medianMinutes: 120,
  moreSessionsThanPercent: 40,
  moreMinutesThanPercent: 70,
};

export const savedView = (id: number, name: string, filters: object = {}, isStartView = false) => ({
  id,
  name,
  isStartView,
  filters: { period: 'lastMonth', start: null, end: null, userIds: [], resourceIds: [], ...filters },
});

export function resetState() {
  Object.assign(state, { permissions: ['resources.reports.export'], data: figures, error: null });
  Object.assign(state, { views: [], viewsError: false, viewsPending: false, viewsStale: false });
  state.groups = { data: [{ id: 3, name: '3D printers' }] };
  state.resources = {
    isSuccess: true,
    data: {
      data: [
        { id: 4, name: 'Prusa', groups: [{ id: 3 }] },
        { id: 5, name: 'Laser', groups: [{ id: 9 }] },
      ],
    },
  };
  state.peopleList = { data: { pages: [{ data: [user(7, 'Ada'), user(8, 'Grace')] }] } };
  state.resourceList = { data: { pages: [{ data: [{ id: 4, name: 'Prusa' }] }] } };
  vi.clearAllMocks();
}

/** The address shown, and the browser's own back button. */
export let url = '';
export let back: () => void;
function Location() {
  const { pathname, search } = useLocation();
  url = pathname + search;
  return null;
}
/** What the star of the page pins; nothing stands for the page itself. */
export let pinTarget: unknown;
function PinTarget() {
  pinTarget = useContext(DashboardPinTargetContext);
  return null;
}
function Page() {
  const navigate = useNavigate();
  const [, render] = useState(0);
  back = () => navigate(-1);
  return (
    <RouterProvider navigate={(to) => navigate(to)}>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => render((count) => count + 1)}>Render again</button>
      <PageHeaderAccessoryProvider accessory={PinTarget}>
        <StatisticsPage />
      </PageHeaderAccessoryProvider>
      <Location />
    </RouterProvider>
  );
}
/** The last entry is the shown one. */
export const renderPage = (...entries: string[]) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={entries.length > 0 ? entries : ['/statistics']}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
export const byCy = (value: string) => document.querySelector(`[data-cy="${value}"]`);
export const heading = (name: string) => screen.queryByText(name, { selector: 'h3, [data-slot="card-title"]' });
export const goBack = () => userEvent.click(screen.getByRole('button', { name: 'Back' }));
/** As when the saved views arrive, or change, while the page is shown. */
export const renderAgain = () => userEvent.click(screen.getByRole('button', { name: 'Render again' }));
export const openPicker = (name: 'people' | 'resource') =>
  userEvent.click(byCy(`statistics-${name}-select`)?.querySelector('button') as HTMLElement);
export const lastQuery = (spy: typeof state.allQuery) => spy.mock.lastCall?.[0].query;
export const openMore = () => userEvent.click(byCy('statistics-more-button') as HTMLElement);
export const openPeriod = () => userEvent.click(byCy('statistics-period-button') as HTMLElement);
export const closePanel = () => userEvent.keyboard('{Escape}');
export const toggleHideNames = async () => {
  await openMore();
  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));
  await closePanel();
};
