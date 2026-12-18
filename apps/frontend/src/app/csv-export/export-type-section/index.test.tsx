import { cleanup, fireEvent, render } from '@testing-library/react';
import { CalendarDate } from '@internationalized/date';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExportTypeSection } from './index';
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  modules: ['billing'] as string[],
  valid: true,
  licenseFailed: false,
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    hasPermission: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('@attraccess/react-query-client', () => {
  const rowCount = () => ({ data: { total: 3 }, status: 'success' });
  return {
    useGetLicenseInformation: () =>
      state.licenseFailed
        ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
        : { data: { valid: state.valid, modules: state.modules } },
    useGetResourceUsageHoursInDateRange: rowCount,
    useGetResourceHoursSummaryInDateRange: rowCount,
    useGetBillingTransactionsInDateRange: rowCount,
  };
});
afterEach(cleanup);
beforeEach(() => {
  state.permissions = [];
  state.modules = ['billing'];
  state.valid = true;
  state.licenseFailed = false;
});
const range = { start: new CalendarDate(2026, 9, 1), end: new CalendarDate(2026, 9, 3) };
const card = (dataCy: string) => document.querySelector(`[data-cy="${dataCy}-card"]`);
const renderSection = (onOpen = vi.fn()) =>
  render(<ExportTypeSection range={range} onOpen={onOpen} t={(key) => key} />);

it('offers the resource hours summary export to users who may export resource reports', () => {
  state.permissions = ['resources.reports.export'];
  const onOpen = vi.fn();
  renderSection(onOpen);
  expect(card('csv-export-resourceUsageHours')).toBeTruthy();
  expect(card('csv-export-resourceHoursSummary')).toBeTruthy();
  expect(card('csv-export-billingTransactions')).toBeNull();
  fireEvent.click(document.querySelector('[data-cy="csv-export-resourceHoursSummary-button"]') as Element);
  expect(onOpen).toHaveBeenCalledWith('resourceHoursSummary');
});

it.each([[['billing.manage']], [['billing.read']], [['billing.manage', 'billing.read']]])(
  'shows nothing to users with only %j',
  (held) => {
    state.permissions = held;
    renderSection();
    expect(card('csv-export-resourceHoursSummary')).toBeNull();
    expect(card('csv-export-resourceUsageHours')).toBeNull();
    expect(card('csv-export-billingTransactions')).toBeNull();
  },
);

it('offers the billing export with resources.reports.export, billing.read and the billing license module', () => {
  state.permissions = ['resources.reports.export', 'billing.read'];
  renderSection();
  expect(card('csv-export-resourceUsageHours')).toBeTruthy();
  expect(card('csv-export-billingTransactions')).toBeTruthy();
});

it('hides the billing export without billing.read, without the export permission and without the license', () => {
  state.permissions = ['resources.reports.export', 'billing.manage'];
  renderSection();
  expect(card('csv-export-billingTransactions')).toBeNull();
  cleanup();

  state.permissions = ['billing.read', 'billing.manage'];
  renderSection();
  expect(card('csv-export-billingTransactions')).toBeNull();
  cleanup();

  state.permissions = ['resources.reports.export', 'billing.read'];
  state.modules = [];
  renderSection();
  expect(card('csv-export-resourceUsageHours')).toBeTruthy();
  expect(card('csv-export-billingTransactions')).toBeNull();
});

it('hides the billing export when the license is invalid, although it lists billing', () => {
  state.permissions = ['resources.reports.export', 'billing.read'];
  state.valid = false;
  renderSection();
  expect(card('csv-export-resourceUsageHours')).toBeTruthy();
  expect(card('csv-export-billingTransactions')).toBeNull();
});

it('hides the billing export when the license failed to load', () => {
  state.permissions = ['resources.reports.export', 'billing.read'];
  state.licenseFailed = true;
  renderSection();
  expect(card('csv-export-resourceUsageHours')).toBeTruthy();
  expect(card('csv-export-billingTransactions')).toBeNull();
});
