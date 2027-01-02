import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProjectSummaryCards } from './index';
import { failedQuery, retryingQuery } from '../../../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  loading: false,
  summary: undefined as
    | undefined
    | {
        totalSessions?: number;
        totalMinutes?: number;
        totalMachineMinutes?: number;
        totalSpend?: number;
        currency: string;
        minorUnit: number;
      },
  query: vi.fn(),
  result: undefined as object | undefined,
  billing: 'licensed',
}));
vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: state.billing, refusal: null }),
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key }),
    // honours the options, so the hours cards are checked for their one-decimal format
    useNumberFormatter: (options?: Intl.NumberFormatOptions) => (value: number) =>
      new Intl.NumberFormat('en', options).format(value),
  }))()),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetProjectUsageStats: (params: unknown) => {
    state.query(params);
    return state.result ?? { data: { summary: state.summary }, isLoading: state.loading };
  },
}));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  state.loading = false;
  state.summary = undefined;
  state.result = undefined;
  state.billing = 'licensed';
});
it('shows empty results and loads the requested project', () => {
  render(<ProjectSummaryCards projectId={7} />);
  expect(state.query).toHaveBeenCalledWith({ path: { id: 7 } });
  expect(screen.getAllByText('summary.empty')).toHaveLength(4);
});
it('shows skeletons while loading instead of an empty result', () => {
  state.loading = true;
  render(<ProjectSummaryCards projectId={7} />);
  expect(screen.queryByText('summary.empty')).toBeNull();
  expect(document.querySelectorAll('.skeleton')).toHaveLength(4);
});
it('formats sessions, person and machine hours (one decimal) and database currency amounts', () => {
  state.summary = {
    totalSessions: 4,
    totalMinutes: 100,
    totalMachineMinutes: 45,
    totalSpend: 12345,
    currency: 'EUR',
    minorUnit: 2,
  };
  render(<ProjectSummaryCards projectId={7} />);
  expect(screen.getByText('4')).toBeTruthy();
  expect(screen.getByText('1.7')).toBeTruthy();
  expect(screen.getByText('0.8')).toBeTruthy();
  expect(screen.getByText('EUR 123.45')).toBeTruthy();
});
it('defaults omitted totals to zero and respects currencies without fractional units', () => {
  state.summary = { totalSpend: 123, currency: 'JPY', minorUnit: 0 };
  render(<ProjectSummaryCards projectId={7} />);
  expect(screen.getAllByText('0')).toHaveLength(3);
  expect(screen.getByText('JPY 123')).toBeTruthy();
});
it('says that the statistics could not be loaded instead of showing no data, also while retrying', () => {
  const failure = failedQuery();
  state.result = failure;
  const view = render(<ProjectSummaryCards projectId={7} />);
  expect(screen.getByRole('alert').textContent).toContain('summary.loadError');
  expect(screen.queryByText('summary.empty')).toBeNull();
  screen.getByRole('button', { name: 'Retry' }).click();
  expect(failure.refetch).toHaveBeenCalled();

  state.result = retryingQuery();
  view.rerender(<ProjectSummaryCards projectId={7} />);
  expect(screen.getByRole('alert')).toBeTruthy();
  // Another project starts without it.
  view.rerender(<ProjectSummaryCards projectId={8} />);
  expect(screen.queryByRole('alert')).toBeNull();
});
it('keeps the numbers after a failed refresh', () => {
  state.result = failedQuery({ data: { summary: { totalSessions: 4, currency: 'EUR', minorUnit: 2 } } });
  render(<ProjectSummaryCards projectId={7} />);
  expect(screen.getByText('4')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('has no spend card without the billing module', () => {
  state.billing = 'missing';
  state.summary = { totalSpend: 12345, currency: 'EUR', minorUnit: 2 };
  render(<ProjectSummaryCards projectId={7} />);
  expect(screen.queryByText('EUR 123.45')).toBeNull();
  expect(screen.getAllByText('0')).toHaveLength(3);
});
