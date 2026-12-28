import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MyUsageStatisticsDto, UsageStatisticsDto } from '@attraccess/react-query-client';
import { MyStatisticsPage } from './MyStatisticsPage';
import { WorkshopStatisticsPage } from './WorkshopStatisticsPage';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  mine: undefined as unknown,
  all: undefined as unknown,
  error: null as Error | null,
  groups: undefined as unknown,
  query: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetMyUsageStatistics: () => ({ data: state.mine, error: state.error, refetch: state.refetch }),
  useGetUsageStatistics: (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
    if (!enabled) return {};
    state.query(options);
    return { data: state.all, error: state.error };
  },
  useResourceGroupsGetMany: () => state.groups,
}));
vi.mock('./MonthlyHoursChart', () => ({ MonthlyHoursChart: () => <div /> }));

const user = (id: number, firstName: string) => ({ id, username: `user${id}`, firstName, lastName: null });
const mine: MyUsageStatisticsDto = {
  sessions: 4,
  minutes: 90,
  activeDays: 3,
  longestSessionMinutes: 60,
  resources: [{ resourceId: 1, resourceName: 'Laser', sessions: 4, minutes: 90 }],
  months: [],
  community: {
    activeMembersAtLeast: 20,
    medianSessions: 5,
    medianMinutes: 120,
    moreSessionsThanPercent: 40,
    moreMinutesThanPercent: 70,
  },
};
const all: UsageStatisticsDto = {
  summary: {
    sessions: 5,
    minutes: 3000,
    activeMembers: 2,
    resourcesUsed: 1,
    newcomers: 1,
    introductions: 2,
    maintenances: 0,
    previous: { sessions: 1, minutes: 60, activeMembers: 1 },
  },
  members: [
    { user: user(7, 'Ada'), sessions: 1, minutes: 2400, activeDays: 1, resourcesUsed: 1, longestSessionMinutes: 2400 },
    { user: user(8, 'Grace'), sessions: 4, minutes: 600, activeDays: 4, resourcesUsed: 1, longestSessionMinutes: 200 },
  ],
  helpers: [{ user: user(8, 'Grace'), introductions: 2, supervisedSessions: 0, maintenances: 0 }],
  longestSessions: [
    { user: user(7, 'Ada'), resourceId: 1, resourceName: 'Prusa', startTime: '2026-03-01T10:00:00Z', minutes: 2400 },
  ],
  resources: [
    { resourceId: 1, resourceName: 'Prusa', sessions: 5, minutes: 3000, members: 2, longestSessionMinutes: 2400 },
  ],
  months: [],
  weekdayHours: [{ weekday: 7, hour: 10, sessions: 5 }],
};

beforeEach(() => {
  Object.assign(state, { permissions: [], mine, all, error: null });
  state.groups = { data: [{ id: 3, name: '3D printers' }] };
  state.query.mockClear();
});
afterEach(cleanup);

const renderPage = (page: React.ReactElement, url = '/statistics') =>
  render(<MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>);
const byCy = (value: string) => document.querySelector(`[data-cy="${value}"]`);

it('compares a member with the others and offers no way to the figures of all', () => {
  renderPage(<MyStatisticsPage />);
  expect(byCy('statistics-comparison')).toHaveTextContent('70%');
  expect(byCy('statistics-comparison')).toHaveTextContent('40%');
  expect(screen.getByText('Laser')).toBeInTheDocument();
  expect(byCy('statistics-tabs')).toBeNull();
});

it('explains a missing comparison', () => {
  state.mine = { ...mine, community: null };
  renderPage(<MyStatisticsPage />);
  expect(byCy('statistics-comparison')).toBeNull();
  expect(screen.getByText(/at least 28 days/)).toBeInTheDocument();
});

it('offers a retry when loading failed', async () => {
  Object.assign(state, { mine: undefined, error: new Error('no connection') });
  renderPage(<MyStatisticsPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the statistics');
  await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
  expect(state.refetch).toHaveBeenCalled();
});

it('hides every name with one switch, with the same number in each table', async () => {
  state.permissions = ['resources.reports.export'];
  renderPage(<WorkshopStatisticsPage />, '/statistics/workshop');
  expect(byCy('statistics-tabs')).not.toBeNull();
  expect(screen.getAllByText('Ada')).toHaveLength(2);

  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));

  expect(screen.queryByText(/Ada|Grace/)).toBeNull();
  expect(byCy('statistics-longest')).toHaveTextContent('Member 1');
  expect(byCy('statistics-helpers')).toHaveTextContent('Member 2');
});

it('asks only for the group and session length in the URL', () => {
  renderPage(<WorkshopStatisticsPage />, '/statistics/workshop?group=3&period=lastYear&maxHours=48');
  expect(state.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ resourceGroupId: 3, maxSessionHours: 48 }),
  });
  cleanup();
  renderPage(<WorkshopStatisticsPage />, '/statistics/workshop?group=99');
  expect(state.query).toHaveBeenLastCalledWith({ query: expect.objectContaining({ resourceGroupId: undefined }) });
});

it('never shows the figures of all machines while the group in the URL cannot be read', () => {
  state.groups = { data: undefined, isLoading: true };
  renderPage(<WorkshopStatisticsPage />, '/statistics/workshop?group=3');
  expect(state.query).not.toHaveBeenCalled();
  expect(byCy('statistics-summary')).toBeNull();
  cleanup();
  state.groups = { data: undefined, error: new Error('no connection') };
  renderPage(<WorkshopStatisticsPage />, '/statistics/workshop?group=3');
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the statistics');
  expect(byCy('statistics-summary')).toBeNull();
});
