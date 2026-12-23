// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
import type { DataTableColumn } from './types';
import { useTableUrlState } from './useTableUrlState';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Machine {
  id: number;
  name: string;
  hours: number | null;
}

const machines: Machine[] = [
  { id: 1, name: 'Laser', hours: 12 },
  { id: 2, name: 'Drill', hours: null },
  { id: 3, name: 'Printer 10', hours: 3 },
  { id: 4, name: 'Printer 2', hours: 40 },
];

const columns: DataTableColumn<Machine>[] = [
  {
    id: 'name',
    header: 'Name',
    isRowHeader: true,
    sortable: true,
    searchable: true,
    sortValue: (row) => row.name,
    cell: (row) => row.name,
  },
  { id: 'hours', header: 'Hours', sortable: true, sortValue: (row) => row.hours, cell: (row) => row.hours ?? '-' },
  { id: 'actions', header: 'Actions', isActions: true, cell: () => null },
];

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderTable(url = '/', props: Partial<Parameters<typeof DataTable<Machine>>[0]> = {}) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <DataTable<Machine> aria-label="Machines" columns={columns} rows={machines} search {...props} />
      <Location />
    </MemoryRouter>,
  );
}

const rowNames = (table = screen.getByRole('grid')) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('rowheader')[0].textContent);
const header = (name: string, table = screen.getByRole('grid')) => within(table).getByRole('columnheader', { name });
const search = () => screen.getByRole('searchbox');
const url = () => decodeURIComponent(screen.getByTestId('location').textContent ?? '');

describe('DataTable', () => {
  it('keeps the given order without a sort and sorts ascending, then descending on header press', async () => {
    renderTable();
    expect(rowNames()).toEqual(['Laser', 'Drill', 'Printer 10', 'Printer 2']);

    await userEvent.click(header('Name'));
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(rowNames()).toEqual(['Drill', 'Laser', 'Printer 2', 'Printer 10']);
    expect(url()).toBe('?sort=name:asc');

    await userEvent.click(header('Name'));
    expect(header('Name')).toHaveAttribute('aria-sort', 'descending');
    expect(rowNames()).toEqual(['Printer 10', 'Printer 2', 'Laser', 'Drill']);
    expect(url()).toBe('?sort=name:desc');
  });

  it('shows the default sort and puts empty values last', async () => {
    renderTable('/', { defaultSort: { column: 'hours', direction: 'descending' } });
    expect(header('Hours')).toHaveAttribute('aria-sort', 'descending');
    expect(rowNames()).toEqual(['Printer 2', 'Laser', 'Printer 10', 'Drill']);
    expect(url()).toBe('');

    await userEvent.click(header('Hours'));
    expect(rowNames()).toEqual(['Printer 10', 'Laser', 'Printer 2', 'Drill']);
  });

  it('never makes the actions column sortable', () => {
    renderTable();
    expect(header('Actions')).not.toHaveAttribute('aria-sort');
  });

  it('filters as you type and offers to clear a search that matches nothing', async () => {
    renderTable();
    await userEvent.type(search(), 'printer');
    expect(rowNames()).toEqual(['Printer 10', 'Printer 2']);
    expect(url()).toBe('?q=printer');

    await userEvent.type(search(), ' x');
    expect(screen.getByText('No entries match your search')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('grid')).getByRole('button', { name: 'Clear search' }));
    expect(search()).toHaveValue('');
    expect(rowNames()).toHaveLength(4);
    expect(url()).toBe('');
  });

  it('shows the plain empty state when there are no rows at all', () => {
    renderTable('/', { rows: [], emptyMessage: 'No machines yet' });
    expect(screen.getByText('No machines yet')).toBeInTheDocument();
    expect(screen.queryByText('No entries match your search')).not.toBeInTheDocument();
  });

  it('pages over the filtered rows and goes back to page 1 when the sort or search changes', async () => {
    renderTable('/?page=2', { pageSize: 3 });
    expect(rowNames()).toEqual(['Printer 2']);
    expect(screen.getByText('4–4 of 4')).toBeInTheDocument();

    await userEvent.click(header('Name'));
    expect(url()).toBe('?sort=name:asc');
    expect(rowNames()).toEqual(['Drill', 'Laser', 'Printer 2']);

    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(url()).toBe('?sort=name:asc&page=2');
    await userEvent.type(search(), 'l');
    expect(url()).toBe('?sort=name:asc&q=l');
    expect(rowNames()).toEqual(['Drill', 'Laser']);
  });

  it('restores sort, search and page from a URL and keeps the page’s other params', () => {
    renderTable('/?resourceId=7&sort=hours:asc&q=printer&page=1', { pageSize: 1 });
    expect(search()).toHaveValue('printer');
    expect(header('Hours')).toHaveAttribute('aria-sort', 'ascending');
    expect(rowNames()).toEqual(['Printer 10']);
    expect(url()).toContain('resourceId=7');
  });

  it('falls back to the defaults for invalid URL values', () => {
    renderTable('/?sort=nope:sideways&page=-3', {
      pageSize: 2,
      defaultSort: { column: 'name', direction: 'ascending' },
    });
    expect(rowNames()).toEqual(['Drill', 'Laser']);
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');

    cleanup();
    renderTable('/?sort=actions:asc&page=99', { pageSize: 2 });
    expect(rowNames()).toEqual(['Printer 10', 'Printer 2']);
  });

  it('keeps two prefixed tables on one page apart', async () => {
    render(
      <MemoryRouter initialEntries={['/?b.sort=name:desc']}>
        <DataTable<Machine> aria-label="A" columns={columns} rows={machines} urlPrefix="a" search />
        <DataTable<Machine> aria-label="B" columns={columns} rows={machines} urlPrefix="b" />
        <Location />
      </MemoryRouter>,
    );
    const [a, b] = screen.getAllByRole('grid');
    expect(rowNames(b)).toEqual(['Printer 10', 'Printer 2', 'Laser', 'Drill']);
    expect(rowNames(a)).toEqual(['Laser', 'Drill', 'Printer 10', 'Printer 2']);

    await userEvent.click(header('Hours', a));
    expect(url()).toBe('?b.sort=name:desc&a.sort=hours:asc');
    expect(rowNames(b)).toEqual(['Printer 10', 'Printer 2', 'Laser', 'Drill']);
  });

  it('reports sort, search and page in server mode, with the search debounced', async () => {
    const queries: string[] = [];
    function ServerTable() {
      const state = useTableUrlState({ prefix: 'srv' });
      queries.push(`${state.sort?.column ?? '-'}|${state.debouncedQuery}|${state.page}`);
      return (
        <DataTable<Machine>
          aria-label="Server"
          columns={columns}
          rows={machines}
          mode="server"
          totalItems={40}
          pageSize={2}
          state={state}
          search
        />
      );
    }
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <MemoryRouter initialEntries={['/?srv.page=3']}>
        <ServerTable />
        <Location />
      </MemoryRouter>,
    );
    // The API pages: the table shows the rows it is given, more than a page here, as they are.
    const givenOrder = ['Laser', 'Drill', 'Printer 10', 'Printer 2'];
    expect(rowNames()).toEqual(givenOrder);
    expect(screen.getByText('5–6 of 40')).toBeInTheDocument();

    await userEvent.click(header('Name'));
    expect(queries.at(-1)).toBe('name||1');
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(rowNames()).toEqual(givenOrder);

    await userEvent.type(search(), 'la');
    expect(queries.at(-1)).toBe('name||1');
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(queries.at(-1)).toBe('name|la|1');
    expect(url()).toBe('?srv.sort=name:asc&srv.q=la');
    expect(rowNames()).toEqual(givenOrder);

    // Clearing the search reaches the query at once, without waiting for the debounce.
    await userEvent.clear(search());
    expect(queries.at(-1)).toBe('name||1');
    expect(url()).toBe('?srv.sort=name:asc');
  });

  describe('server page clamp', () => {
    function ServerTable(
      props: Readonly<{ rows: Machine[] | undefined; total: number | undefined; isPlaceholderData?: boolean }>,
    ) {
      const state = useTableUrlState({ prefix: 'srv' });
      return (
        <DataTable<Machine>
          aria-label="Server"
          columns={columns}
          rows={props.rows}
          mode="server"
          totalItems={props.total}
          isPlaceholderData={props.isPlaceholderData}
          pageSize={10}
          state={state}
        />
      );
    }
    const tree = (initialUrl: string, props: Parameters<typeof ServerTable>[0]) => (
      <MemoryRouter initialEntries={[initialUrl]}>
        <ServerTable {...props} />
        <Location />
      </MemoryRouter>
    );
    const settle = () => act(async () => undefined);

    it('moves a server table past its last page back to the last page', async () => {
      const view = render(tree('/?srv.page=9999&other=1', { rows: [], total: 12 }));
      expect(await screen.findByText('11–12 of 12')).toBeInTheDocument();
      expect(url()).toBe('?srv.page=2&other=1');

      // The last rows go away, e.g. deleted elsewhere: the API answers page 2 with no rows and a total of 10.
      view.rerender(tree('/?srv.page=9999&other=1', { rows: [], total: 10 }));
      await settle();
      expect(url()).toBe('?other=1');
    });

    it('keeps the page while an earlier query’s rows stand in for it', async () => {
      // e.g. Forward from `?q=x` (3 results) to `?page=2`: react-query keeps the 3 rows until page 2 arrives.
      const view = render(tree('/?srv.page=2', { rows: machines.slice(0, 3), total: 3 }));
      await settle();
      expect(url()).toBe('?srv.page=2');

      // The same with an earlier query that matched nothing.
      view.rerender(tree('/?srv.page=2', { rows: [], total: 0, isPlaceholderData: true }));
      await settle();
      expect(url()).toBe('?srv.page=2');
    });

    it('moves a page of a settled empty result back to page 1', async () => {
      render(tree('/?srv.page=3&other=1', { rows: [], total: 0 }));
      await settle();
      expect(url()).toBe('?other=1');
    });

    it('keeps the page after a failed request the table is not told about', async () => {
      const view = render(tree('/?srv.page=3', { rows: undefined, total: 0 }));
      await settle();
      expect(url()).toBe('?srv.page=3');

      view.rerender(tree('/?srv.page=3', { rows: undefined, total: undefined }));
      await settle();
      expect(url()).toBe('?srv.page=3');
    });
  });

  it('keeps sort and search when new rows arrive', async () => {
    const tree = (rows: Machine[]) => (
      <MemoryRouter>
        <DataTable<Machine> aria-label="Machines" columns={columns} rows={rows} search />
        <Location />
      </MemoryRouter>
    );
    const view = render(tree(machines));
    await userEvent.click(header('Name'));
    await userEvent.type(search(), 'printer');
    expect(rowNames()).toEqual(['Printer 2', 'Printer 10']);

    // A live refetch: new row objects, as many as before, one of them renamed.
    view.rerender(
      tree(machines.map((machine) => ({ ...machine, name: machine.id === 1 ? 'Printer 3' : machine.name }))),
    );
    expect(search()).toHaveValue('printer');
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(rowNames()).toEqual(['Printer 2', 'Printer 3', 'Printer 10']);
    expect(url()).toBe('?sort=name:asc&q=printer');
  });

  it('shows the loading state, not "no match", while a searched client table loads', () => {
    renderTable('/?q=printer', { rows: undefined, isLoading: true, loadingLabel: 'Loading machines' });
    expect(screen.getByRole('progressbar', { name: 'Loading machines' })).toBeInTheDocument();
    expect(screen.queryByText('No entries match your search')).not.toBeInTheDocument();
  });

  it('marks the search field and its input for end-to-end tests', () => {
    renderTable('/', { 'data-cy': 'machines' });
    expect(document.querySelector('[data-cy="machines-search"]')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="machines-search-input"]')).toBe(search());
  });

  it('keeps sort and search out of the URL when asked to', async () => {
    renderTable('/', { persistInUrl: false });
    await userEvent.click(header('Name'));
    await userEvent.type(search(), 'p');
    expect(rowNames()).toEqual(['Printer 2', 'Printer 10']);
    expect(url()).toBe('');
  });

  describe('load error', () => {
    const error = { onRetry: vi.fn() };

    it('renders with the default title and calls onRetry from its button', async () => {
      const onRetry = vi.fn();
      renderTable('/', { rows: undefined, error: { onRetry }, emptyMessage: 'Nothing here' });
      // Announced: the failure can come without a user action, and no toast says so.
      expect(screen.getByRole('alert')).toHaveTextContent('Could not load the entries');
      expect(screen.queryByText('Nothing here')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(onRetry).toHaveBeenCalledOnce();
    });

    it('shows the title and description without an alert box inside the table', () => {
      renderTable('/', { rows: undefined, error: { title: 'No machines', description: 'Try again later' } });
      const message = screen.getByRole('alert');
      expect(message).toHaveTextContent('No machines');
      expect(message).toHaveTextContent('Try again later');
      expect(document.querySelector('[data-slot^="alert"]')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('stays within the visible part of a table that is wider than the screen', () => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(private readonly measure: (entries: unknown[]) => void) {}
          observe() {
            this.measure([]);
          }
          unobserve = vi.fn();
          disconnect = vi.fn();
        },
      );
      // A table sized by its content: while the message is capped, the scroll area is no wider than the cap.
      let available = 303;
      const message = () => document.querySelector<HTMLElement>('[data-cy="machines-load-error"]')?.parentElement;
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
        () => parseInt(message()?.style.maxWidth ?? '', 10) || available,
      );
      renderTable('/', { rows: undefined, error, 'data-cy': 'machines' });

      expect(message()).toHaveClass('sticky', 'left-0');
      expect(message()).toHaveStyle({ maxWidth: '304px' });

      available = 600;
      act(() => void window.dispatchEvent(new Event('resize')));
      expect(message()).toHaveStyle({ maxWidth: '601px' });
    });

    it('gives way to loading', () => {
      renderTable('/', { rows: undefined, error, isLoading: true, loadingLabel: 'Loading machines' });
      expect(screen.getByRole('progressbar', { name: 'Loading machines' })).toBeInTheDocument();
      expect(screen.queryByText('Could not load the entries')).not.toBeInTheDocument();
    });

    it('is hidden while there are rows', () => {
      renderTable('/', { error });
      expect(rowNames()).toHaveLength(4);
      expect(screen.queryByText('Could not load the entries')).not.toBeInTheDocument();
    });

    it('beats the empty and the no-match states', () => {
      renderTable('/?q=printer', { rows: [], error, emptyMessage: 'Nothing here' });
      expect(screen.getByText('Could not load the entries')).toBeInTheDocument();
      expect(screen.queryByText('No entries match your search')).not.toBeInTheDocument();
      expect(screen.queryByText('Nothing here')).not.toBeInTheDocument();
    });
  });
});
