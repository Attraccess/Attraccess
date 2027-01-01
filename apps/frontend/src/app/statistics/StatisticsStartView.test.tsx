import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  byCy,
  closePanel,
  goBack,
  lastQuery,
  openMore,
  renderAgain,
  renderPage,
  resetState,
  savedView,
  url,
} from './statisticsPage.test-fixture';
import { state } from './statisticsPage.test-mocks';

vi.mock('../../hooks/useAuth', async () => (await import('./statisticsPage.test-mocks')).authMock());
vi.mock('@attraccess/react-query-client', async (importOriginal) =>
  (await import('./statisticsPage.test-mocks')).reactQueryMock(importOriginal),
);
vi.mock('./MonthlyHoursChart', () => ({ MonthlyHoursChart: () => <div /> }));

beforeEach(resetState);
afterEach(cleanup);

const viewsButton = () => byCy('statistics-views-button') as HTMLElement;
const sortMembers = () => userEvent.click(byCy('statistics-members')?.querySelector('th') as HTMLElement);

it('opens the start view for an address without filters, and asks for nothing else first', async () => {
  state.viewsPending = true;
  renderPage();
  expect(state.allQuery).not.toHaveBeenCalled();
  cleanup();

  state.viewsPending = false;
  state.views = [savedView(1, 'Other'), savedView(2, 'Laser', { resourceIds: [4] }, true)];
  renderPage('/resources', '/statistics');

  expect(url).toBe('/statistics?period=lastMonth&resources=4&view=2');
  expect(
    state.allQuery.mock.calls.every(
      ([options]) => (options as { query: { resourceIds?: number[] } }).query.resourceIds?.[0] === 4,
    ),
  ).toBe(true);
  expect(viewsButton()).toHaveTextContent('Laser');
  // the bare address is replaced, so Back leaves the page
  await goBack();
  // The harness shows the page on every path; what counts is that the step before is not the bare address.
  expect(url).toMatch(/^\/resources/);
});

it('lets an address with filters win over the start view', () => {
  state.views = [savedView(2, 'Laser', { resourceIds: [4] }, true)];
  renderPage('/statistics?users=7');

  expect(url).toBe('/statistics?users=7');
});

it('opens the view of an address that only names one, as a dashboard tile does', () => {
  state.views = [savedView(3, 'Tile', { maxSessionHours: 48 })];
  renderPage('/statistics?view=3');

  expect(url).toBe('/statistics?period=lastMonth&maxHours=48&view=3');
});

it('shows the standard with a notice when the saved views cannot be loaded', () => {
  state.viewsError = true;
  renderPage();

  expect(byCy('statistics-view-failed')).toHaveAttribute('role', 'alert');
  expect(lastQuery(state.allQuery)).toBeDefined();
});

it('stays on the standard when a view becomes the start view meanwhile, also after sorting a table', async () => {
  state.views = [savedView(2, 'Laser', { resourceIds: [4] })];
  renderPage();
  expect(url).toBe('/statistics?period=last12m');

  state.views = [savedView(2, 'Laser', { resourceIds: [4] }, true)];
  await renderAgain();
  await sortMembers();

  expect(url).toMatch(/^\/statistics\?period=last12m&members\.sort=/);
  expect(lastQuery(state.allQuery).resourceIds).toBeUndefined();
});

it('waits for the views as they are stored now, not those of an earlier visit', async () => {
  state.viewsStale = true;
  state.views = [savedView(2, 'Old', { resourceIds: [5] }, true)];
  renderPage('/statistics?view=2');
  expect(url).toBe('/statistics?view=2');
  expect(state.allQuery).not.toHaveBeenCalled();
  // The address does not have the view's filters yet, so it is not a changed one that a save could overwrite.
  expect(viewsButton()).toHaveAccessibleName('Saved views');
  expect(byCy('statistics-reset')).toBeNull();
  await userEvent.click(viewsButton());
  expect(byCy('statistics-view-save-changes')).toBeNull();
  expect(byCy('statistics-view-save-as')).toBeDisabled();
  await closePanel();
  expect(state.viewsOptions).toMatchObject({ refetchOnMount: 'always' });

  state.viewsStale = false;
  state.views = [savedView(2, 'New', { resourceIds: [4] }, true)];
  await renderAgain();
  expect(url).toBe('/statistics?period=lastMonth&resources=4&view=2');
});

it('opens the view of a tile once the views can be loaded again, never as a changed one', async () => {
  state.viewsError = true;
  renderPage('/statistics?view=3');
  expect(byCy('statistics-view-failed')).toBeInTheDocument();
  expect(url).toBe('/statistics?view=3');

  state.viewsError = false;
  state.views = [savedView(3, 'Tile', { resourceIds: [4] })];
  await renderAgain();

  expect(url).toBe('/statistics?period=lastMonth&resources=4&view=3');
  expect(viewsButton()).toHaveAccessibleName('Saved views: Tile');
  expect(byCy('statistics-view-failed')).toBeNull();
});

it('lets go of a view that could not be loaded when a filter is changed', async () => {
  state.viewsError = true;
  renderPage('/statistics?view=3');
  await openMore();
  await userEvent.click(byCy('statistics-max-hours')?.querySelector('button') as HTMLElement);
  await userEvent.click(document.querySelector('[role="option"][data-key="48"]') as HTMLElement);

  expect(url).toBe('/statistics?period=last12m&maxHours=48');
});

it('says that the view of a tile no longer exists, until something else is shown', async () => {
  renderPage('/statistics?view=5');

  expect(url).toBe('/statistics?period=last12m');
  expect(byCy('statistics-view-gone')).toBeInTheDocument();
  await sortMembers();
  expect(byCy('statistics-view-gone')).toBeNull();
});

it('moves the range of an open view along when it is opened again the next day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    state.views = [savedView(2, 'Last month', {}, true)];
    vi.setSystemTime(new Date(2026, 3, 30));
    renderPage();
    expect(lastQuery(state.allQuery)).toMatchObject({ start: new Date(2026, 2, 1).toISOString() });

    vi.setSystemTime(new Date(2026, 4, 1));
    await userEvent.click(viewsButton());
    await userEvent.click(byCy('statistics-view-open') as HTMLElement);
    expect(lastQuery(state.allQuery)).toMatchObject({ start: new Date(2026, 3, 1).toISOString() });
  } finally {
    vi.useRealTimers();
  }
});
