// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { keepPreviousData, type Query, type QueryKey, type UseQueryResult } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
import type { ServerDataTableColumn } from './types';
import {
  type ServerTableQueryOptions,
  type ServerTableSortField,
  type UseServerTableQueryOptions,
  useServerTableQuery,
} from './useServerTableQuery';

interface Machine {
  id: number;
  name: string;
}

interface MachinePage {
  data: Machine[];
  total: number;
}

/** The client options of a generated list hook, as the API client generator writes them. */
interface ListMachinesOptions {
  path: { siteId: number };
  query?: {
    page?: number;
    limit?: number;
    search?: string;
    sortBy?: 'name' | 'createdAt';
    sortDirection?: 'asc' | 'desc';
    archived?: boolean;
    beforeId?: number;
  };
}

type SortField = ServerTableSortField<ListMachinesOptions>;

const columns: ServerDataTableColumn<Machine, SortField>[] = [
  { id: 'name', header: 'Name', isRowHeader: true, sortable: true, cell: (machine) => machine.name },
  // A column that does not sort may have any id.
  { id: 'notes', header: 'Notes', cell: () => '' },
];

// A sortable column outside the API's sort fields does not compile.
export const misspelled: ServerDataTableColumn<Machine, SortField>[] = [
  // @ts-expect-error 'nmae' is not a sort field of the API.
  { id: 'nmae', header: 'Name', sortable: true },
];

/** The fields of a query result the hook reads. */
interface QueryState {
  data?: MachinePage;
  isLoading?: boolean;
  isError?: boolean;
  isFetching?: boolean;
  isPaused?: boolean;
  isPlaceholderData?: boolean;
  error?: Error | null;
}

const query = vi.hoisted(() => ({ result: {} as QueryState, refetch: vi.fn() }));

const useListMachines = vi.fn(
  (
    _clientOptions: ListMachinesOptions,
    _queryKey?: undefined,
    _options?: ServerTableQueryOptions<MachinePage, Error>,
  ) => ({ refetch: query.refetch, ...query.result }) as unknown as UseQueryResult<MachinePage, Error>,
);

const loaded = (data: MachinePage, extra: QueryState = {}) => {
  query.result = { data, isLoading: false, isError: false, isFetching: false, isPlaceholderData: false, ...extra };
};
const machines = (count: number): Machine[] =>
  Array.from({ length: count }, (_, index) => ({ id: index + 1, name: `Machine ${index + 1}` }));

type Options = Partial<UseServerTableQueryOptions<ListMachinesOptions, MachinePage, Error, Machine>>;

function Machines({ options }: Readonly<{ options?: Options }>) {
  const { tableProps } = useServerTableQuery(useListMachines, {
    columns,
    path: { siteId: 4 },
    pageSize: 2,
    search: true,
    ...options,
  });
  return <DataTable<Machine> {...tableProps} aria-label="Machines" columns={columns} search emptyMessage="None" />;
}

function Location() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function open(url = '/', options?: Options) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Machines options={options} />
      <Location />
    </MemoryRouter>,
  );
}

const lastRequest = () => useListMachines.mock.lastCall?.[0];
const lastOptions = () => useListMachines.mock.lastCall?.[2];
const location = () => screen.getByTestId('location').textContent;

beforeEach(() => {
  useListMachines.mockClear();
  query.refetch.mockClear();
  loaded({ data: machines(2), total: 2 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useServerTableQuery', () => {
  it('sends page, limit and the path, and no sort or search the table does not have', () => {
    loaded({ data: machines(2), total: 12 });
    open();
    expect(lastRequest()).toEqual({ path: { siteId: 4 }, query: { page: 1, limit: 2 } });
    expect(screen.getByRole('navigation')).toBeInTheDocument();
  });

  it('sends the page, the trimmed search and the sort of the URL as API params', () => {
    loaded({ data: machines(2), total: 12 });
    open('/?page=3&q=%20laser%20&sort=name:desc');
    expect(lastRequest()).toEqual({
      path: { siteId: 4 },
      query: { page: 3, limit: 2, search: 'laser', sortBy: 'name', sortDirection: 'desc' },
    });
  });

  it('sends the default sort and ignores a sort the columns do not offer', () => {
    open('/?sort=notes:asc', { defaultSort: { column: 'name', direction: 'ascending' } });
    expect(lastRequest()?.query).toEqual({ page: 1, limit: 2, sortBy: 'name', sortDirection: 'asc' });
  });

  it('adds the page’s own params, also from the table state, without letting them replace the managed ones', () => {
    open('/?archived=show', {
      filters: [{ id: 'archived', defaultValue: 'hide' }],
      query: (state) => ({ archived: state.filters.archived === 'show', page: 99 }),
    });
    expect(lastRequest()?.query).toEqual({ page: 1, limit: 2, archived: true });
  });

  it('sends the search once typing paused and a blank search not at all, or empty when asked to', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await userEvent.type(screen.getByRole('searchbox'), ' dri');
    expect(lastRequest()?.query).not.toHaveProperty('search');
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(lastRequest()?.query).toMatchObject({ search: 'dri' });
    cleanup();

    open('/', { search: { sendEmpty: true } });
    expect(lastRequest()?.query).toMatchObject({ search: '' });
  });

  it('keeps the previous rows while the next query loads unless the page opts out, and passes its options', () => {
    open('/', { queryOptions: { enabled: false, refetchInterval: 1000 } });
    expect(lastOptions()).toEqual({ placeholderData: expect.any(Function), enabled: false, refetchInterval: 1000 });
    cleanup();

    open('/', { queryOptions: { placeholderData: undefined } });
    expect(lastOptions()?.placeholderData).toBeUndefined();
  });

  it('keeps the previous rows for the same path only, not for another entity’s list', () => {
    open('/');
    const placeholder = lastOptions()?.placeholderData as (
      previousData: MachinePage | undefined,
      previousQuery: Query<MachinePage, unknown, MachinePage, QueryKey> | undefined,
    ) => MachinePage | undefined;
    const previous = { data: machines(2), total: 2 };
    const queryOf = (path: ListMachinesOptions['path']) =>
      ({ queryKey: ['ListMachines', { path, query: { page: 1 } }] }) as unknown as Query<
        MachinePage,
        unknown,
        MachinePage,
        QueryKey
      >;

    // Another page, sort or search of the same site keeps the shown rows.
    expect(placeholder(previous, queryOf({ siteId: 4 }))).toBe(previous);
    // Another site's rows must not stand in for this site's.
    expect(placeholder(previous, queryOf({ siteId: 5 }))).toBeUndefined();
    expect(placeholder(undefined, undefined)).toBeUndefined();
    cleanup();

    // A list without path params is always the same list.
    open('/', { path: undefined });
    expect(lastOptions()?.placeholderData).toBe(keepPreviousData);
  });

  it('keeps the page while earlier rows stand in for it', async () => {
    loaded({ data: [], total: 2 }, { isPlaceholderData: true });
    open('/?page=5');
    await act(async () => undefined);
    expect(location()).toBe('?page=5');
  });

  it('moves a page past the end back to the last page', async () => {
    loaded({ data: [], total: 3 });
    open('/?page=9');
    await act(async () => undefined);
    expect(location()).toBe('?page=2');
  });

  it('shows the error with a retry, keeps the page without data, and retries the query', async () => {
    query.result = { data: undefined, isLoading: false, isError: true, isFetching: false };
    open('/?page=9', { errorMessage: { title: 'Machines failed' } });
    await act(async () => undefined);
    expect(location()).toBe('?page=9');
    expect(screen.getByText('Machines failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(query.refetch).toHaveBeenCalledOnce();
  });

  it('shows a first load that waits for the network as loading, not as an empty list', () => {
    query.result = { data: undefined, isLoading: false, isError: false, isFetching: false, isPaused: true };
    open();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('None')).not.toBeInTheDocument();
  });

  it('shows the retry as pending while the query fetches again', () => {
    query.result = { data: undefined, isLoading: false, isError: true, isFetching: true };
    open();
    expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
  });

  it('keeps the error, with a pending retry, while the retry waits for the network', () => {
    const page = () => (
      <MemoryRouter>
        <Machines />
      </MemoryRouter>
    );
    query.result = { data: undefined, isLoading: false, isError: true, isFetching: false, error: new Error('x') };
    const view = render(page());
    query.result = {
      data: undefined,
      isLoading: false,
      isError: false,
      isFetching: false,
      isPaused: true,
      error: null,
    };
    view.rerender(page());
    expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
  });

  it('keeps the error and its pending retry while the retry runs, instead of a spinner or another page’s rows', async () => {
    const failed: QueryState = {
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      error: new Error('x'),
    };
    query.result = failed;
    const view = open('/?page=2', { errorMessage: { title: 'Machines failed' } });
    // TanStack Query v5 sets a query without data back to pending for a retry; placeholder data shows page 1's rows.
    query.result = {
      data: { data: machines(1), total: 3 },
      isLoading: false,
      isError: false,
      isFetching: true,
      isPlaceholderData: true,
      error: null,
    };
    view.rerender(
      <MemoryRouter initialEntries={['/?page=2']}>
        <Machines options={{ errorMessage: { title: 'Machines failed' } }} />
        <Location />
      </MemoryRouter>,
    );
    expect(screen.getByText('Machines failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
    expect(screen.queryByText('Machine 1')).toBeNull();
    // The page's own rows end the kept error.
    loaded({ data: machines(2), total: 3 });
    view.rerender(
      <MemoryRouter initialEntries={['/?page=2']}>
        <Machines options={{ errorMessage: { title: 'Machines failed' } }} />
        <Location />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Machines failed')).toBeNull();
    expect(screen.getByText('Machine 2')).toBeInTheDocument();
  });

  it('selects the rows again only when the data or the selector changes', () => {
    const data = { data: machines(2), total: 2 };
    loaded(data);
    const selectRows = vi.fn((page: MachinePage) => page.data);
    const view = open('/', { selectRows });
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <Machines options={{ selectRows }} />
        <Location />
      </MemoryRouter>,
    );
    expect(selectRows).toHaveBeenCalledTimes(1);
  });

  it('reads rows and total with the given selectors and hides the pager when the page shows its own', () => {
    query.result = { data: { items: machines(1), count: 30 } as unknown as MachinePage, isLoading: false };
    open('/', {
      pagination: false,
      selectRows: (data) => (data as unknown as { items: Machine[] }).items,
      selectTotal: (data) => (data as unknown as { count: number }).count,
    });
    expect(screen.getByText('Machine 1')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(lastRequest()?.query).toEqual({ page: 1, limit: 2 });
  });

  it('sends only the sort, and the caller’s cursor, for a list without pages', () => {
    loaded({ data: machines(2), total: 12 });
    open('/?page=3&q=x&sort=name:asc', { pageSize: undefined, search: false, query: { beforeId: 7, limit: 50 } });
    expect(lastRequest()?.query).toEqual({ beforeId: 7, limit: 50, sortBy: 'name', sortDirection: 'asc' });
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('returns the params it sent, e.g. for an export of the same rows', () => {
    let sent: unknown;
    function Params() {
      sent = useServerTableQuery(useListMachines, {
        columns,
        path: { siteId: 4 },
        query: { archived: true },
      }).params;
      return null;
    }
    render(
      <MemoryRouter initialEntries={['/?sort=name:desc']}>
        <Params />
      </MemoryRouter>,
    );
    expect(sent).toEqual({ archived: true, sortBy: 'name', sortDirection: 'desc' });
    expect(sent).toEqual(lastRequest()?.query);
  });
});
