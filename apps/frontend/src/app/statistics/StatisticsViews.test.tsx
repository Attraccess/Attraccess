import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ApiError, UseDashboardGetPinsKeyFn, UseGetStatisticsViewsKeyFn } from '@attraccess/react-query-client';
import {
  renderPage,
  savedView,
  figures,
  byCy,
  goBack,
  lastQuery,
  openMore,
  openPeriod,
  pinTarget,
  closePanel,
  toggleHideNames,
  url,
  resetState,
} from './statisticsPage.test-fixture';
import { state } from './statisticsPage.test-mocks';

vi.mock('../../hooks/useAuth', async () => (await import('./statisticsPage.test-mocks')).authMock());
vi.mock('@attraccess/react-query-client', async (importOriginal) =>
  (await import('./statisticsPage.test-mocks')).reactQueryMock(importOriginal),
);
vi.mock('./MonthlyHoursChart', () => ({ MonthlyHoursChart: () => <div /> }));

beforeEach(resetState);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const openViews = () => userEvent.click(byCy('statistics-views-button') as HTMLElement);
const viewsButton = () => byCy('statistics-views-button') as HTMLElement;

it('offers a reset only when something differs from the standard, and then stays on the standard', async () => {
  renderPage('/statistics?period=last12m');
  expect(byCy('statistics-reset')).toBeNull();
  cleanup();

  state.views = [savedView(2, 'Start', {}, true)];
  renderPage('/statistics?period=lastYear&users=7&maxHours=48&view=2&members.sort=name%3Aasc');
  await userEvent.click(byCy('statistics-reset') as HTMLElement);

  expect(url).toBe('/statistics?members.sort=name%3Aasc&period=last12m');
  expect(byCy('statistics-reset')).toBeNull();
});

it('names the set filters on their buttons and counts those behind More', () => {
  renderPage('/statistics?period=custom&start=2026-03-01&end=2026-03-31&users=7&resources=4&group=3&maxHours=48');

  expect(byCy('statistics-period-button')).toHaveAccessibleName(/^Time range: .+ – .+/);
  expect(byCy('statistics-people-select')).toHaveTextContent('Ada');
  expect(byCy('statistics-resource-select')).toHaveTextContent('Prusa');
  expect(byCy('statistics-more-button')).toHaveTextContent('More · 2');
  expect(byCy('statistics-more-button')).toHaveAccessibleName('More · 2: 3D printers, up to 48 h');
});

it('shows that names are hidden on the closed More button, without counting it', async () => {
  renderPage('/statistics?period=last12m');
  await toggleHideNames();

  expect(byCy('statistics-more-button')).toHaveAccessibleName('More, Names are hidden');
  expect(byCy('statistics-reset')).toBeNull();
});

it('keeps the calendar in the time range panel, and only for a custom range', async () => {
  renderPage('/statistics?period=lastYear');
  expect(byCy('statistics-range-calendar')).toBeNull();
  await openPeriod();
  expect(byCy('statistics-range-calendar')).toBeNull();

  await userEvent.click(screen.getByRole('option', { name: 'Custom' }));

  expect(url).toContain('period=custom&start=');
  expect(screen.getByRole('application', { name: /Time range/ })).toBeInTheDocument();
});

it('says when the open view was changed, saves the change, and stops saying so when set back', async () => {
  state.views = [savedView(2, 'Laser', { resourceIds: [4] })];
  state.updateView.mockResolvedValue({});
  renderPage('/statistics?period=lastMonth&resources=4&view=2');
  expect(viewsButton()).toHaveAccessibleName('Saved views: Laser');

  await openMore();
  await userEvent.click(screen.getByRole('button', { name: /All sessions/ }));
  await userEvent.click(screen.getByRole('option', { name: 'Only up to 48 hours' }));
  await closePanel();
  expect(viewsButton()).toHaveAccessibleName('Saved views: Laser, changed');

  await openViews();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes to "Laser"' }));

  expect(state.updateView).toHaveBeenCalledWith({
    path: { id: 2 },
    body: { filters: expect.objectContaining({ period: 'lastMonth', resourceIds: [4], maxSessionHours: 48 }) },
  });
  await goBack();
  expect(viewsButton()).toHaveAccessibleName('Saved views: Laser');
});

it('opens a view from the menu as a step in the history, replacing every filter', async () => {
  state.views = [savedView(2, 'Laser', { resourceIds: [4] })];
  renderPage('/statistics?period=thisYear&users=7&maxHours=24');
  await openViews();

  await userEvent.click(byCy('statistics-view-open') as HTMLElement);

  expect(url).toBe('/statistics?period=lastMonth&resources=4&view=2');
  await goBack();
  expect(url).toBe('/statistics?period=thisYear&users=7&maxHours=24');
});

it('saves what is shown under a name, once, and says when the name is taken', async () => {
  state.createView.mockResolvedValue(savedView(9, 'Mine'));
  renderPage('/statistics?period=lastMonth');
  await openViews();
  expect(byCy('statistics-views-list')).toHaveTextContent('Save the filters you look at often');
  await userEvent.click(screen.getByRole('button', { name: 'Save as new view…' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('moves along');

  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Enter a name')).toBeInTheDocument();
  expect(state.createView).not.toHaveBeenCalled();

  await userEvent.type(byCy('statistics-view-name') as HTMLElement, ' Mine ');
  await userEvent.dblClick(screen.getByRole('button', { name: 'Save' }));

  expect(state.createView).toHaveBeenCalledTimes(1);
  expect(state.createView).toHaveBeenCalledWith({
    body: { name: 'Mine', filters: expect.objectContaining({ period: 'lastMonth', userIds: [] }) },
  });
  await waitFor(() => expect(url).toBe('/statistics?period=lastMonth&view=9'));
  cleanup();

  state.createView.mockRejectedValue(new ApiError({} as never, { status: 409 } as never, 'taken'));
  renderPage('/statistics?period=lastMonth');
  await openViews();
  await userEvent.click(screen.getByRole('button', { name: 'Save as new view…' }));
  await userEvent.type(byCy('statistics-view-name') as HTMLElement, 'Mine');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('You already have a view with this name')).toBeInTheDocument();
});

it('deletes a view after asking, and closes it', async () => {
  state.views = [savedView(2, 'Laser')];
  state.deleteView.mockResolvedValue(undefined);
  renderPage('/statistics?period=lastMonth&view=2');
  await openViews();
  await userEvent.click(screen.getByRole('button', { name: /Laser/, expanded: false }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  expect(state.deleteView).not.toHaveBeenCalled();

  await userEvent.click(byCy('statistics-view-delete-confirm') as HTMLElement);

  expect(state.deleteView).toHaveBeenCalledWith({ path: { id: 2 } });
  await waitFor(() => expect(url).toBe('/statistics?period=lastMonth'));
});

it('warns that unknown entries of the open view still limit the figures', () => {
  state.views = [savedView(2, 'Gone', { resourceIds: [4, 77] })];
  renderPage('/statistics?period=lastMonth&resources=4,77&view=2');

  expect(byCy('statistics-view-unknown')).toBeInTheDocument();
  expect(lastQuery(state.allQuery)).toMatchObject({ resourceIds: [4, 77] });
});

it("ignores a view that is not the viewer's own, and keeps the filters of the link", () => {
  renderPage('/statistics?period=lastMonth&resources=4&view=99');

  expect(lastQuery(state.allQuery)).toMatchObject({ resourceIds: [4] });
  expect(viewsButton()).toHaveAccessibleName('Saved views');
  expect(byCy('statistics-view-unknown')).toBeNull();
});

it('opens a view with people without the permission for the own figures only, and offers no overwrite', async () => {
  state.permissions = [];
  state.views = [savedView(2, 'Team', { userIds: [7, 8] })];
  renderPage('/statistics?period=thisYear&users=7,8&view=2');

  expect(byCy('statistics-view-only-own')).toBeInTheDocument();
  expect(lastQuery(state.ownQuery)).not.toHaveProperty('userIds');
  await openViews();
  expect(screen.queryByRole('button', { name: /Save changes/ })).toBeNull();
});

it('shows no view name on the button, and counts people in summaries, while names are hidden', async () => {
  state.views = [savedView(2, 'Ada and Grace', { userIds: [7, 8] })];
  renderPage('/statistics?period=lastMonth&users=7,8&view=2');
  await toggleHideNames();

  expect(viewsButton()).toHaveAccessibleName('Saved views: a view is open');
  expect(viewsButton()).not.toHaveTextContent('Ada');
  await openViews();
  expect(byCy('statistics-views-list')).toHaveTextContent('2 people');
});

it('moves a relative range along with the day the view is opened, and keeps fixed dates', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    state.views = [
      savedView(2, 'Last month', {}, true),
      savedView(3, 'Fixed', { period: 'custom', start: '2026-03-01', end: '2026-03-31' }),
    ];
    for (const [today, month] of [
      [new Date(2026, 3, 15), 2],
      [new Date(2026, 6, 15), 5],
    ] as const) {
      vi.setSystemTime(today);
      renderPage('/statistics');
      expect(lastQuery(state.allQuery)).toMatchObject({ start: new Date(2026, month, 1).toISOString() });
      cleanup();
    }
    renderPage('/statistics?view=3');
    expect(lastQuery(state.allQuery)).toMatchObject({ start: new Date(2026, 2, 1).toISOString() });
  } finally {
    vi.useRealTimers();
  }
});

it('says in a summary what it counts, as a line holds several filters', async () => {
  state.views = [savedView(2, 'Many', { userIds: [7, 8, 9], resourceIds: [4, 5, 6] })];
  renderPage('/statistics?period=last12m');
  await openViews();

  expect(byCy('statistics-views-list')).toHaveTextContent('3 people · 3 resources');
});

it('names a resource that only the figures know, in the summary as well', async () => {
  state.permissions = [];
  state.data = { ...figures, resources: [{ ...figures.resources[0], resourceId: 77, resourceName: 'Hidden mill' }] };
  state.views = [savedView(2, 'Mill', { resourceIds: [77] })];
  renderPage('/statistics?period=lastMonth&resources=77&view=2');
  await openViews();

  expect(byCy('statistics-views-list')).toHaveTextContent('Hidden mill');
  expect(byCy('statistics-view-unknown')).toBeNull();
});

it('does not call a resource unknown before the figures that may name it are there', () => {
  state.data = undefined;
  state.views = [savedView(2, 'Mill', { resourceIds: [77] })];
  renderPage('/statistics?period=lastMonth&resources=77&view=2');

  expect(byCy('statistics-view-unknown')).toBeNull();
});

it('moves the focus to the filters when Reset disappears with only the time range set', async () => {
  renderPage('/statistics?period=thisYear');
  await userEvent.click(byCy('statistics-reset') as HTMLElement);

  await waitFor(() => expect(screen.getByRole('group', { name: 'Filters' })).toHaveFocus());
});

it('names the period in the address after a row was selected on the bare page', async () => {
  renderPage();
  await userEvent.click(within(byCy('statistics-members') as HTMLElement).getByRole('row', { name: /Ada/ }));

  expect(url).toBe('/statistics?period=last12m&users=7');
});

it('closes the question about a view that was already deleted elsewhere', async () => {
  state.views = [savedView(2, 'Laser')];
  state.deleteView.mockRejectedValue(new ApiError({ method: 'DELETE', url: '' }, { status: 404 } as never, ''));
  renderPage('/statistics?period=lastMonth&view=2');
  await openViews();
  await userEvent.click(screen.getByRole('button', { name: /Laser/, expanded: false }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await userEvent.click(byCy('statistics-view-delete-confirm') as HTMLElement);

  await waitFor(() => expect(url).toBe('/statistics?period=lastMonth'));
});

it('renames a view from its name, and marks and unmarks the start view', async () => {
  const views = [savedView(2, 'Laser'), savedView(3, 'Mill', {}, true)];
  state.views = views;
  state.updateView.mockResolvedValue({});
  renderPage('/statistics?period=last12m');
  const invalidated = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
  const choose = async (view: RegExp, action: string) => {
    await openViews();
    await userEvent.click(screen.getByRole('button', { name: view, expanded: false }));
    await userEvent.click(screen.getByRole('menuitem', { name: action }));
  };
  await openViews();
  expect(screen.getByRole('button', { name: /^Mill ?Start view · / })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Laser ?Start view/ })).toBeNull();
  await closePanel();

  await choose(/Laser/, 'Rename');
  expect(byCy('statistics-view-name')).toHaveValue('Laser');
  await userEvent.type(byCy('statistics-view-name') as HTMLElement, ' 2');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(state.updateView).toHaveBeenLastCalledWith({ path: { id: 2 }, body: { name: 'Laser 2' } });
  await waitFor(() => expect(byCy('statistics-view-name')).toBeNull());
  // the tiles of the dashboard show the names too
  expect(invalidated.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
    UseGetStatisticsViewsKeyFn(),
    UseDashboardGetPinsKeyFn(),
  ]);

  await choose(/Mill/, 'Stop using as start view');
  expect(state.updateView).toHaveBeenLastCalledWith({ path: { id: 3 }, body: { isStartView: false } });
  await closePanel();
  await choose(/Laser/, 'Use as start view');
  expect(state.updateView).toHaveBeenLastCalledWith({ path: { id: 2 }, body: { isStartView: true } });
});

it('sends one request for two presses that arrive before anything is shown', async () => {
  state.createView.mockResolvedValue(savedView(9, 'Mine'));
  state.updateView.mockResolvedValue({});
  state.views = [savedView(2, 'Laser')];
  renderPage('/statistics?period=lastMonth&maxHours=48&view=2');
  await openViews();
  const change = byCy('statistics-view-save-changes') as HTMLElement;
  act(() => {
    change.click();
    change.click();
  });
  await waitFor(() => expect(byCy('statistics-view-save-changes')).toBeNull());
  expect(state.updateView).toHaveBeenCalledTimes(1);

  await openViews();
  await userEvent.click(screen.getByRole('button', { name: 'Save as new view…' }));
  await userEvent.type(byCy('statistics-view-name') as HTMLElement, 'Mine');
  const form = byCy('statistics-view-dialog') as HTMLElement;
  await act(async () => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(state.createView).toHaveBeenCalledTimes(1);
});

it.each([
  ['a person', { userIds: [7, 99] }, 'users=7,99'],
  ['a group', { groupId: 99 }, 'group=99'],
])('says that %s the view names is unknown', (_, filters, search) => {
  state.views = [savedView(2, 'Gone', filters)];
  renderPage(`/statistics?period=lastMonth&${search}&view=2`);

  expect(byCy('statistics-view-unknown')).toBeInTheDocument();
});

it('saves no people of an address without the permission to choose them', async () => {
  state.permissions = [];
  state.createView.mockResolvedValue(savedView(9, 'Mine'));
  renderPage('/statistics?period=lastMonth&users=7,8');
  await openViews();
  await userEvent.click(screen.getByRole('button', { name: 'Save as new view…' }));
  await userEvent.type(byCy('statistics-view-name') as HTMLElement, 'Mine');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));

  expect(state.createView).toHaveBeenCalledWith({
    body: { name: 'Mine', filters: expect.objectContaining({ userIds: [] }) },
  });
  await waitFor(() => expect(url).toBe('/statistics?period=lastMonth&view=9'));
});

it('closes a view with Reset also when its filters are the standard for the viewer', async () => {
  state.permissions = [];
  state.views = [savedView(2, 'Team', { period: 'last12m', userIds: [7, 8] })];
  renderPage('/statistics?period=last12m&users=7,8&view=2');
  expect(viewsButton()).toHaveAccessibleName('Saved views: Team');

  await userEvent.click(byCy('statistics-reset') as HTMLElement);

  expect(url).toBe('/statistics?period=last12m');
  expect(byCy('statistics-view-only-own')).toBeNull();
});

it('pins the open view, and otherwise the page', () => {
  state.views = [savedView(2, 'Laser')];
  renderPage('/statistics?period=lastMonth&view=2');
  expect(pinTarget).toEqual({ itemType: 'statistics-view', itemId: '2' });
  cleanup();

  renderPage('/statistics?period=lastMonth');
  expect(pinTarget).toBeNull();
});
