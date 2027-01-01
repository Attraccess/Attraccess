import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byCy, renderPage, resetState, savedView, url } from './statisticsPage.test-fixture';
import { state } from './statisticsPage.test-mocks';

vi.mock('../../hooks/useAuth', async () => (await import('./statisticsPage.test-mocks')).authMock());
vi.mock('@attraccess/react-query-client', async (importOriginal) =>
  (await import('./statisticsPage.test-mocks')).reactQueryMock(importOriginal),
);
vi.mock('./MonthlyHoursChart', () => ({ MonthlyHoursChart: () => <div /> }));

beforeEach(() => {
  resetState();
  // A phone: the buttons of the filter bar do not fit side by side.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (cy: string) => userEvent.click(byCy(cy) as HTMLElement);

it('has one button for all filters but the time range, and says what they are set to', () => {
  renderPage('/statistics?period=last12m&users=7&resources=4&group=3&maxHours=48');

  expect(byCy('statistics-filters-button')).toHaveTextContent('Filters · 4');
  expect(byCy('statistics-filter-summary')).toHaveTextContent('Ada · Prusa · 3D printers · up to 48 h');
  expect(byCy('statistics-people-select')).toBeNull();
  expect(byCy('statistics-more-button')).toBeNull();
});

it('has no summary and no count while only the time range is set', () => {
  renderPage('/statistics?period=thisYear');

  expect(byCy('statistics-filters-button')).toHaveTextContent(/^Filters$/);
  expect(byCy('statistics-period-button')).toHaveAccessibleName('Time range: This year');
  expect(byCy('statistics-filter-summary')).toBeNull();
});

it('opens every filter but the time range in a sheet, with a reset', async () => {
  renderPage('/statistics?period=last12m&maxHours=48');
  await press('statistics-filters-button');

  expect(byCy('statistics-people-select')).not.toBeNull();
  expect(byCy('statistics-resource-select')).not.toBeNull();
  expect(byCy('statistics-group')).not.toBeNull();
  expect(byCy('statistics-max-hours')).not.toBeNull();
  expect(screen.getByRole('switch', { name: 'Hide names' })).toBeInTheDocument();

  await press('statistics-reset');
  expect(url).toBe('/statistics?period=last12m');
  await press('statistics-filters-done');
  await waitFor(() => expect(byCy('statistics-group')).toBeNull());
});

it('opens the time ranges in a sheet of their own', async () => {
  renderPage('/statistics?period=last12m');
  await press('statistics-period-button');
  await userEvent.click(screen.getByRole('option', { name: 'Last month' }));

  expect(url).toBe('/statistics?period=lastMonth');
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('option', { name: 'Last month' })).toBeNull());
});

it('counts people in the line below the bar while names are hidden', async () => {
  renderPage('/statistics?period=last12m&users=7,8');
  await press('statistics-filters-button');
  await userEvent.click(screen.getByRole('switch', { name: 'Hide names' }));
  await press('statistics-filters-done');

  expect(byCy('statistics-filter-summary')).toHaveTextContent('2 people');
  expect(byCy('statistics-filters-button')).toHaveTextContent('Names are hidden');
});

it('opens the saved views in a sheet from an icon that names the open view', async () => {
  state.views = [savedView(2, 'Laser'), savedView(3, 'Mill', { maxSessionHours: 48 })];
  renderPage('/statistics?period=lastMonth&view=2');
  expect(byCy('statistics-views-button')).toHaveAccessibleName('Saved views: Laser');
  expect(byCy('statistics-views-button')).not.toHaveTextContent('Laser');

  await press('statistics-views-button');
  await userEvent.click(screen.getByRole('button', { name: /^Mill/ }));

  expect(url).toBe('/statistics?period=lastMonth&maxHours=48&view=3');
  await waitFor(() => expect(byCy('statistics-views-list')).toBeNull());
});
