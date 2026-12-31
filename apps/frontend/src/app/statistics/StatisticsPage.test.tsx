import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RouterProvider } from '@heroui/react';
import type { UsageStatisticsDto } from '@attraccess/react-query-client';
import { StatisticsPage } from './StatisticsPage';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  data: undefined as unknown,
  error: null as Error | null,
  groups: undefined as unknown,
  resources: undefined as unknown,
  allQuery: vi.fn(),
  ownQuery: vi.fn(),
  userLookup: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('@attraccess/react-query-client', () => {
  const statistics =
    (spy: (options: unknown) => void) =>
    (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
      if (!enabled) return {};
      spy(options);
      return { data: state.data, error: state.error, refetch: state.refetch };
    };
  const list = () => ({ data: undefined, isLoading: false, isError: false, hasNextPage: false });
  return {
    useGetUsageStatistics: statistics(state.allQuery),
    useGetMyUsageStatistics: statistics(state.ownQuery),
    useResourceGroupsGetMany: () => state.groups,
    useGetAllResources: () => state.resources,
    useGetAllResourcesInfinite: list,
    useFindMany: (options: unknown, _key: unknown, { enabled }: { enabled: boolean }) => {
      if (enabled) state.userLookup(options);
      return { data: { data: [{ id: 7, username: 'ada', firstName: 'Ada', lastName: null }] } };
    },
    useFindManyInfinite: list,
  };
});
vi.mock('./MonthlyHoursChart', () => ({ MonthlyHoursChart: () => <div /> }));

const user = (id: number, firstName: string) => ({ id, username: `user${id}`, firstName, lastName: null });
const figures: UsageStatisticsDto = {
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
const comparison = {
  activeMembersAtLeast: 20,
  medianSessions: 5,
  medianMinutes: 120,
  moreSessionsThanPercent: 40,
  moreMinutesThanPercent: 70,
};

beforeEach(() => {
  Object.assign(state, { permissions: ['resources.reports.export'], data: figures, error: null });
  state.groups = { data: [{ id: 3, name: '3D printers' }] };
  state.resources = { data: { data: [{ id: 4, name: 'Prusa', groups: [{ id: 3 }] }] } };
  vi.clearAllMocks();
});
afterEach(cleanup);

let url = '';
function Location() {
  const { pathname, search } = useLocation();
  url = pathname + search;
  return null;
}
function Page() {
  const navigate = useNavigate();
  return (
    <RouterProvider navigate={(to) => navigate(to)}>
      <button onClick={() => navigate(-1)}>Back</button>
      <StatisticsPage />
      <Location />
    </RouterProvider>
  );
}
/** The last entry is the shown one. */
const renderPage = (...entries: string[]) => {
  render(
    <MemoryRouter initialEntries={entries.length > 0 ? entries : ['/statistics']}>
      <Page />
    </MemoryRouter>,
  );
};
const byCy = (value: string) => document.querySelector(`[data-cy="${value}"]`);
const heading = (name: string) => screen.queryByText(name, { selector: 'h3, [data-slot="card-title"]' });
const lastQuery = (spy: typeof state.allQuery) => spy.mock.lastCall?.[0].query;

it('shows everybody to people with the permission while nobody is selected', () => {
  renderPage();

  expect(lastQuery(state.allQuery)).toMatchObject({ userIds: undefined, resourceIds: undefined });
  expect(state.ownQuery).not.toHaveBeenCalled();
  expect(heading('Most active members')).toBeInTheDocument();
  expect(screen.getByText('Newly active')).toBeInTheDocument();
  expect(screen.getByText('Active members')).toBeInTheDocument();
  expect(screen.queryByText('Active days')).toBeInTheDocument(); // a column of the members table
  expect(heading('In comparison')).toBeNull();
  expect(byCy('statistics-engagement')).toBeNull();
});

it('shows one person with their comparison and own engagement, without tables of people', () => {
  state.data = { ...figures, community: comparison };
  renderPage('/statistics?users=7');

  expect(lastQuery(state.allQuery)).toMatchObject({ userIds: [7] });
  expect(byCy('statistics-comparison')).toHaveTextContent('This member has more hours than about 70%');
  expect(byCy('statistics-members')).toBeNull();
  expect(byCy('statistics-helpers')).toBeNull();
  expect(byCy('statistics-engagement')).not.toBeNull();
  expect(byCy('statistics-summary')).toHaveTextContent('Longest session');
  expect(byCy('statistics-summary')).not.toHaveTextContent('Active members');
  expect(byCy('statistics-summary')).not.toHaveTextContent('Newly active');
  // no member column in the longest sessions, no members column in the resources
  expect(byCy('statistics-longest')).not.toHaveTextContent('Member');
  expect(byCy('statistics-resources')).not.toHaveTextContent('Members');
});

it('shows several selected people in a table of their own', () => {
  renderPage('/statistics?users=7,8');

  expect(lastQuery(state.allQuery)).toMatchObject({ userIds: [7, 8] });
  expect(heading('Selected members')).toBeInTheDocument();
  expect(byCy('statistics-summary')).toHaveTextContent('Active members');
  expect(byCy('statistics-summary')).not.toHaveTextContent('Newly active');
  expect(byCy('statistics-summary')).not.toHaveTextContent('Longest session');
  expect(byCy('statistics-helpers')).not.toBeNull();
  expect(heading('In comparison')).toBeNull();
});

it('gives a member only their own figures, whatever the URL says', () => {
  state.permissions = [];
  state.data = { ...figures, community: comparison };
  renderPage('/statistics?users=7,8&resources=4');

  expect(state.allQuery).not.toHaveBeenCalled();
  expect(state.userLookup).not.toHaveBeenCalled();
  expect(lastQuery(state.ownQuery)).not.toHaveProperty('userIds');
  expect(lastQuery(state.ownQuery)).toMatchObject({ resourceIds: [4] });
  expect(byCy('statistics-people')).toBeNull();
  expect(byCy('statistics-hide-names')).toBeNull();
  expect(screen.queryByRole('button', { name: 'CSV export' })).toBeNull();
  expect(byCy('statistics-members')).toBeNull();
  expect(byCy('statistics-comparison')).toHaveTextContent('You have more hours');
});

it('explains why there is no comparison', () => {
  renderPage('/statistics?users=1');
  expect(byCy('statistics-comparison-unavailable')).toHaveTextContent('at least 28 days');
  cleanup();
  renderPage('/statistics?users=1&maxHours=48');
  expect(byCy('statistics-comparison-unavailable')).toHaveTextContent('are filtered');
});

it('hides the resources tile and table when exactly one resource is selected', () => {
  renderPage('/statistics?resources=4');
  expect(byCy('statistics-resources')).toBeNull();
  expect(byCy('statistics-summary')).not.toHaveTextContent('Resources used');
  cleanup();
  renderPage('/statistics?resources=4,5');
  expect(byCy('statistics-resources')).not.toBeNull();
  expect(byCy('statistics-summary')).toHaveTextContent('Resources used');
});

it('sends an unknown group as a filter, so it never shows unfiltered figures', () => {
  renderPage('/statistics?group=99');

  expect(lastQuery(state.allQuery)).toMatchObject({ resourceGroupId: 99 });
});

it('waits with a group in the URL until the groups are read', () => {
  state.groups = { data: undefined, isLoading: true };
  renderPage('/statistics?group=3');
  expect(state.allQuery).not.toHaveBeenCalled();
  expect(byCy('statistics-summary')).toBeNull();
  cleanup();
  state.groups = { data: undefined, error: new Error('no connection') };
  renderPage('/statistics?group=3');
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the statistics');
  expect(byCy('statistics-summary')).toBeNull();
});

it.each(['users=abc', 'users=7,0', 'resources=-1', 'group=x', 'users=99999999999'])(
  'shows no figures for the unreadable filter %s until it is removed',
  async (filter) => {
    renderPage(`/statistics?${filter}&period=lastYear`);
    expect(state.allQuery).not.toHaveBeenCalled();
    expect(byCy('statistics-summary')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Remove that filter' }));

    expect(url).toBe('/statistics?period=lastYear');
    expect(byCy('statistics-summary')).not.toBeNull();
  },
);

it('offers a retry when loading failed', async () => {
  Object.assign(state, { data: undefined, error: new Error('no connection') });
  renderPage();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the statistics');
  await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
  expect(state.refetch).toHaveBeenCalled();
});

it('selects the person or resource of a clicked row and keeps the other filters', async () => {
  renderPage('/statistics?period=lastYear&maxHours=48&members.q=a');
  await userEvent.click(within(byCy('statistics-members') as HTMLElement).getByRole('row', { name: /Ada/ }));
  expect(url).toBe('/statistics?period=lastYear&maxHours=48&users=7');
  cleanup();

  renderPage('/statistics?period=lastYear');
  const resources = byCy('statistics-resources') as HTMLElement;
  const row = resources.querySelector('tbody tr') as HTMLElement;
  row.focus();
  await userEvent.keyboard('{Enter}');
  expect(url).toBe('/statistics?period=lastYear&resources=4');
});

it('keeps every id of a repeated param, so the figures are not narrower than the link asks', () => {
  renderPage('/statistics?users=7&users=8');

  expect(byCy('statistics-members')).toBeInTheDocument();
  expect(state.allQuery.mock.lastCall).toMatchObject([{ query: { userIds: [7, 8] } }]);
});

it('hides every name, with the same number in each table, and makes people rows not clickable', async () => {
  renderPage('/statistics?users=7,8&members.q=Ada');

  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));

  expect(url).toBe('/statistics?users=7%2C8');
  expect(document.body.textContent).not.toMatch(/Ada|Grace/);
  expect(document.body.innerHTML).not.toMatch(/Ada|Grace/);
  expect(byCy('statistics-people-hidden')).toHaveValue('2 selected');
  expect(byCy('statistics-longest')).toHaveTextContent('Member 1');
  expect(byCy('statistics-helpers')).toHaveTextContent('Member 2');
  expect(byCy('statistics-members')?.querySelector('[data-row-href]')).toBeNull();
});

it('removes a searched name that going back restores while names are hidden', async () => {
  renderPage('/statistics?users=7,8&members.q=Ada', '/statistics?users=7,8');
  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));

  await userEvent.click(screen.getByRole('button', { name: 'Back' }));

  expect(url).toBe('/statistics?users=7%2C8');
  expect(document.body.innerHTML).not.toMatch(/Ada|Grace/);
});

it('searches the tables of people without names while they are hidden', async () => {
  renderPage('/statistics');
  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));
  expect(byCy('statistics-members')).not.toHaveTextContent('or a member to see only their figures');

  // of the members, the resources and the engagement table
  const searches = screen.getAllByRole('searchbox');
  expect(searches).toHaveLength(3);
  await userEvent.type(searches[0], 'Member 2');

  await waitFor(() => expect(url).toBe('/statistics?hidden-members.q=Member+2'));
  expect(searches[0]).toHaveValue('Member 2');
});

it('keeps the focus on the picker when "Only me" removes itself', async () => {
  renderPage();

  await userEvent.click(screen.getByRole('button', { name: 'Only me' }));

  expect(document.activeElement).toBe(byCy('statistics-people-select')?.querySelector('button'));
});

it('keeps the selected resources when a new group cannot say which of them it has', async () => {
  state.resources = { data: undefined, isError: true };
  renderPage('/statistics?resources=4,5');

  await userEvent.click(screen.getByRole('button', { name: /All groups/ }));
  await userEvent.click(screen.getByRole('option', { name: '3D printers' }));

  expect(url).toBe('/statistics?resources=4%2C5&group=3');
});

it('does not call a group unknown before the groups are read', () => {
  state.groups = { data: undefined, isLoading: true };
  renderPage('/statistics?group=3');

  expect(screen.getByRole('button', { name: /#3/ })).not.toHaveTextContent('Unknown');
});

it('opens the CSV export with the shown time range and shortcuts to the own figures', async () => {
  renderPage('/statistics?period=custom&start=2026-03-01&end=2026-03-31');
  await userEvent.click(screen.getByRole('button', { name: 'Only me' }));
  expect(url).toContain('users=1');

  await userEvent.click(screen.getByRole('button', { name: 'CSV export' }));

  const [path, search] = url.split('?');
  expect(path).toBe('/csv-export');
  const range = new URLSearchParams(search);
  expect(new Date(range.get('start') as string)).toEqual(new Date(2026, 2, 1));
  expect(new Date(range.get('end') as string)).toEqual(new Date(2026, 2, 31, 23, 59, 59, 999));
});

it('drops selected resources that are not in the newly chosen group', async () => {
  renderPage('/statistics?resources=4,5');

  await userEvent.click(screen.getByRole('button', { name: /All groups/ }));
  await userEvent.click(screen.getByRole('option', { name: '3D printers' }));

  expect(url).toBe('/statistics?resources=4&group=3');
});
