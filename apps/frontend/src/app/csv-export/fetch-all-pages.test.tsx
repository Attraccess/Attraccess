// "Download CSV" loads every page first; a failed page must stop that loading instead of asking again forever.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportProps } from './export-props';
import { BillingTransactionsExport } from './billing-transactions';
import { ResourceHoursSummaryExport } from './resource-hours-summary';
import { ResourceUsageExport } from './resource-usage';

const state = vi.hoisted(() => ({
  /** Every page request, as `[hook, page]`. */
  requests: [] as Array<[string, number]>,
  failPage: 0,
  /** Rows of the range on the server. */
  total: 2,
  failConfiguration: false,
  download: vi.fn(),
}));

const ROWS: Record<string, (id: number) => unknown> = {
  usage: (id) => ({
    id,
    resourceId: 7,
    resource: { id: 7, name: 'Lathe', metadata: null },
    user: { id: 3, username: 'Alice' },
    startTime: '2026-09-01T10:00:00Z',
    endTime: '2026-09-01T11:00:00Z',
    usageInMinutes: 60,
  }),
  hours: (id) => ({ resourceId: id, resourceName: `Resource ${id}`, metadata: null }),
  billing: (id) => ({
    id,
    userId: 3,
    user: { id: 3, username: 'Alice' },
    createdAt: '2026-09-01T10:00:00Z',
    amount: 100,
    status: 'completed',
    items: [],
  }),
};

vi.mock('@attraccess/react-query-client', async () => {
  const { useInfiniteQuery, useQuery } = await import('@tanstack/react-query');
  /** A server answering two pages; `state.failPage` fails one of them. */
  const infinite = (name: string) => (clientOptions: unknown, _key: unknown, options: object) =>
    useInfiniteQuery({
      queryKey: [name, clientOptions],
      queryFn: async ({ pageParam }: { pageParam: number }) => {
        state.requests.push([name, pageParam]);
        // Like a real request, the answer comes a moment later (the page renders as loading meanwhile).
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (pageParam === state.failPage) throw new Error('offline');
        return { data: [ROWS[name](pageParam)], total: state.total, nextPage: pageParam < 2 ? pageParam + 1 : null };
      },
      initialPageParam: 1,
      getNextPageParam: (page: { nextPage: number | null }) => page.nextPage ?? undefined,
      ...options,
    });
  return {
    ApiError: class ApiError extends Error {
      status = 0;
    },
    CsvExportType: {
      RESOURCE_USAGE_HOURS: 'resourceUsageHours',
      RESOURCE_HOURS_SUMMARY: 'resourceHoursSummary',
      BILLING_TRANSACTIONS: 'billingTransactions',
    },
    useGetCsvExportTemplatesKey: 'templates',
    useGetCsvExportTemplates: () => ({ data: [] }),
    useCreateCsvExportTemplate: () => ({ mutate: vi.fn(), isPending: false }),
    useUpdateCsvExportTemplate: () => ({ mutate: vi.fn(), isPending: false }),
    useDeleteCsvExportTemplate: () => ({ mutate: vi.fn(), isPending: false }),
    useGetBillingConfiguration: () =>
      useQuery({
        queryKey: ['configuration'],
        queryFn: async () => {
          if (state.failConfiguration) throw new Error('offline');
          return { minorUnit: 2 };
        },
      }),
    getResourceOperatingDurations: async () => ({ data: {} }),
    useGetResourceUsageHoursInDateRangeInfinite: infinite('usage'),
    useGetResourceHoursSummaryInDateRangeInfinite: infinite('hours'),
    useGetBillingTransactionsInDateRangeInfinite: infinite('billing'),
  };
});

vi.mock('../../utils/download', () => ({ triggerDownload: state.download }));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const range = { start: new Date('2026-09-01T00:00:00Z'), end: new Date('2026-09-02T00:00:00Z') };

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.requests = [];
  state.failPage = 0;
  state.total = 2;
  state.failConfiguration = false;
  state.download.mockReset();
});
afterEach(() => cleanup());

describe.each<[string, string, ComponentType<ExportProps>]>([
  ['resource usage', 'usage', ResourceUsageExport],
  ['resource hours summary', 'hours', ResourceHoursSummaryExport],
  ['billing transactions', 'billing', BillingTransactionsExport],
])('%s export', (_label, name, Export) => {
  const pageRequests = (page: number) => state.requests.filter(([hook, p]) => hook === name && p === page).length;
  const downloadButton = () => screen.getByRole('button', { name: 'Download CSV' });

  it('counts the rows of the whole range before the other pages are loaded', async () => {
    render(<Export {...range} />, { wrapper });

    expect(await screen.findByText('2 total rows', {}, { timeout: 10_000 })).toBeTruthy();
    expect(pageRequests(2)).toBe(0);

    // A row added meanwhile is in the file, so it counts once the last page is there.
    state.total = 3;
    await waitFor(() => expect((downloadButton() as HTMLButtonElement).disabled).toBe(false), { timeout: 10_000 });
    fireEvent.click(downloadButton());
    expect(await screen.findByText('3 total rows', {}, { timeout: 10_000 })).toBeTruthy();
  });

  it('stops loading all rows after a page fails, offers a retry that downloads, and enables Download again', async () => {
    render(<Export {...range} />, { wrapper });
    await waitFor(() => expect((downloadButton() as HTMLButtonElement).disabled).toBe(false), { timeout: 10_000 });

    state.failPage = 2;
    fireEvent.click(downloadButton());

    await waitFor(() => expect(pageRequests(2)).toBeGreaterThan(0));
    // Give a looping effect every chance to ask for the failed page again.
    for (let i = 0; i < 5; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(pageRequests(2)).toBe(1);
    // Announced to screen readers: the alert appears only after the failure.
    const alert = await screen.findByRole('alert', {}, { timeout: 5_000 });
    expect(within(alert).getByText('Loading all rows failed')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText(/missing the permission/)).toBeNull();
    await waitFor(() => expect((downloadButton() as HTMLButtonElement).disabled).toBe(false), { timeout: 10_000 });
    expect(state.download).not.toHaveBeenCalled();

    state.failPage = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    // The alert and its button stay while trying again, so the button keeps focus and shows that it is busy.
    expect(screen.getByRole('button', { name: /Try again/ }).getAttribute('data-pending')).toBe('true');

    // The alert says the file was not downloaded: trying again finishes that download, and the alert goes.
    await waitFor(() => expect(state.download).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByText('Loading all rows failed')).toBeNull());
    for (let i = 0; i < 3; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(pageRequests(2)).toBe(2);
    expect(pageRequests(1)).toBe(1);
    expect(state.download).toHaveBeenCalledOnce();
  });

  it('ends loading all rows with the download, so another range loads only its first page', async () => {
    const { rerender } = render(<Export {...range} />, { wrapper });
    await waitFor(() => expect((downloadButton() as HTMLButtonElement).disabled).toBe(false), { timeout: 10_000 });
    fireEvent.click(downloadButton());
    await waitFor(() => expect(state.download).toHaveBeenCalledOnce(), { timeout: 10_000 });

    // The same page with another range (browser back/forward between two export links): its first page fails.
    state.requests = [];
    state.failPage = 1;
    rerender(<Export start={new Date('2026-10-01T00:00:00Z')} end={new Date('2026-10-02T00:00:00Z')} />);
    expect(await screen.findByText(/missing the permission/, {}, { timeout: 5_000 })).toBeTruthy();
    expect(screen.queryByText('Loading all rows failed')).toBeNull();
    // Every export offers to load a failed range again.
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();

    // Once that range loads, its other pages wait for the next Download.
    state.failPage = 0;
    await act(() => client.refetchQueries({ type: 'active' }));
    await waitFor(() => expect(pageRequests(1)).toBe(2));
    for (let i = 0; i < 5; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(pageRequests(2)).toBe(0);
  });
});

it('loads a failed billing configuration again with Refresh', async () => {
  state.failConfiguration = true;
  render(<BillingTransactionsExport {...range} />, { wrapper });
  expect(await screen.findByText(/missing the permission/, {}, { timeout: 10_000 })).toBeTruthy();

  state.failConfiguration = false;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText('Alice', {}, { timeout: 10_000 })).toBeTruthy();
  expect(screen.queryByText(/missing the permission/)).toBeNull();
});
