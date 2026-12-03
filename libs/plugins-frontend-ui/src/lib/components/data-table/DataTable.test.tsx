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
          rows={machines.slice(0, 2)}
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
    expect(rowNames()).toEqual(['Laser', 'Drill']);
    expect(screen.getByText('5–6 of 40')).toBeInTheDocument();

    await userEvent.click(header('Name'));
    expect(queries.at(-1)).toBe('name||1');

    await userEvent.type(search(), 'la');
    expect(queries.at(-1)).toBe('name||1');
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(queries.at(-1)).toBe('name|la|1');
    expect(url()).toBe('?srv.sort=name:asc&srv.q=la');
  });

  it('moves a server table past its last page back to the last page', async () => {
    function ServerTable({ total }: Readonly<{ total: number }>) {
      const state = useTableUrlState({ prefix: 'srv' });
      return (
        <DataTable<Machine>
          aria-label="Server"
          columns={columns}
          rows={[]}
          mode="server"
          totalItems={total}
          pageSize={10}
          state={state}
        />
      );
    }
    const view = render(
      <MemoryRouter initialEntries={['/?srv.page=9999&other=1']}>
        <ServerTable total={12} />
        <Location />
      </MemoryRouter>,
    );
    expect(await screen.findByText('11–12 of 12')).toBeInTheDocument();
    expect(url()).toBe('?srv.page=2&other=1');

    // The last rows go away, e.g. deleted elsewhere: back to page 1.
    view.rerender(
      <MemoryRouter initialEntries={['/?srv.page=9999&other=1']}>
        <ServerTable total={0} />
        <Location />
      </MemoryRouter>,
    );
    expect(url()).toBe('?other=1');
  });

  it('keeps sort and search out of the URL when asked to', async () => {
    renderTable('/', { persistInUrl: false });
    await userEvent.click(header('Name'));
    await userEvent.type(search(), 'p');
    expect(rowNames()).toEqual(['Printer 2', 'Printer 10']);
    expect(url()).toBe('');
  });
});
