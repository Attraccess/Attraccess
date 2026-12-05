// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
import type { DataTableProps } from './DataTableProps';
import type { DataTableColumn, DataTableFilter, DataTableState } from './types';
import { useTableUrlState } from './useTableUrlState';

afterEach(cleanup);

interface Machine {
  id: number;
  name: string;
  kind: 'laser' | 'printer';
}

const machines: Machine[] = [
  { id: 1, name: 'Laser A', kind: 'laser' },
  { id: 2, name: 'Printer A', kind: 'printer' },
  { id: 3, name: 'Laser B', kind: 'laser' },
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
];

const kindFilter: DataTableFilter<Machine> = {
  id: 'kind',
  label: 'Kind',
  defaultValue: 'all',
  options: [
    { value: 'all', label: 'All kinds' },
    { value: 'laser', label: 'Lasers' },
    { value: 'printer', label: 'Printers' },
  ],
  matches: (row, value) => row.kind === value,
  'data-cy': 'kind-filter',
};

function Location() {
  const location = useLocation();
  return <output data-testid="location">{decodeURIComponent(location.search)}</output>;
}

function renderTable(url = '/', props: Partial<DataTableProps<Machine>> = {}) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <DataTable<Machine>
        aria-label="Machines"
        columns={columns}
        rows={machines}
        search
        filters={[kindFilter]}
        {...props}
      />
      <Location />
    </MemoryRouter>,
  );
}

const rowNames = () =>
  within(screen.getByRole('grid'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent);
const url = () => screen.getByTestId('location').textContent;
const choose = async (filter: RegExp, option: string) => {
  await userEvent.click(screen.getByRole('button', { name: filter }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('DataTable filters', () => {
  it('narrows a client table with a labelled dropdown, keeps it in the URL and never writes the default', async () => {
    renderTable('/?page=2', { pageSize: 2 });
    expect(screen.getByRole('button', { name: /Kind$/ })).toHaveTextContent('All kinds');
    expect(screen.queryByRole('switch')).toBeNull();

    await choose(/Kind$/, 'Lasers');
    expect(rowNames()).toEqual(['Laser A', 'Laser B']);
    // A filter change goes back to page 1.
    expect(url()).toBe('?kind=laser');

    await choose(/Kind$/, 'All kinds');
    expect(rowNames()).toHaveLength(2);
    expect(url()).toBe('');
  });

  it('restores a filter from the URL, under the table prefix or a fixed param', () => {
    renderTable('/?machines.kind=printer', { urlPrefix: 'machines' });
    expect(rowNames()).toEqual(['Printer A']);
    cleanup();

    renderTable('/?type=printer', { filters: [{ ...kindFilter, urlKey: 'type' }] });
    expect(rowNames()).toEqual(['Printer A']);
  });

  it('offers to clear the search and the filters together when nothing matches', async () => {
    renderTable('/?kind=printer&q=laser');
    expect(screen.getByText('No entries match your search and filters')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(url()).toBe('');
    expect(rowNames()).toHaveLength(3);
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('names only the filters when the table has no search field', async () => {
    renderTable('/?kind=printer', { rows: machines.filter((machine) => machine.kind === 'laser'), search: undefined });
    expect(screen.getByText('No entries match your filters')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(url()).toBe('');
    expect(rowNames()).toHaveLength(2);
  });

  it('names only the search when no filter narrows the rows', async () => {
    renderTable('/?q=drill');
    expect(screen.getByText('No entries match your search')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Clear search'));
    expect(url()).toBe('');
  });

  it('reads a value outside the options as the default, so a crafted link filters nothing', () => {
    renderTable('/?kind=bogus');
    expect(screen.getByRole('button', { name: /Kind$/ })).toHaveTextContent('All kinds');
    expect(rowNames()).toHaveLength(3);
  });

  it('treats a value that shows more rows as no filter: empty message, and clearing keeps it', async () => {
    const archived: DataTableFilter<Machine> = {
      id: 'printers',
      label: 'Printers',
      defaultValue: 'hide',
      options: [
        { value: 'hide', label: 'Hide' },
        { value: 'show', label: 'Show' },
      ],
      expandingValues: ['show'],
      matches: (row, value) => value === 'show' || row.kind !== 'printer',
    };
    // Client mode: the default is the narrower view and filters too.
    renderTable('/', { filters: [archived] });
    expect(rowNames()).toEqual(['Laser A', 'Laser B']);
    cleanup();

    renderTable('/?printers=show', { rows: [], emptyMessage: 'No machines yet', filters: [archived] });
    expect(screen.getByText('No machines yet')).toBeInTheDocument();
    cleanup();

    renderTable('/?printers=show&q=drill', { filters: [archived] });
    expect(screen.getByText('No entries match your search')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Clear search'));
    expect(url()).toBe('?printers=show');
    expect(rowNames()).toHaveLength(3);
  });

  it('keeps filters in local state when the table stays out of the URL, going back to page 1', async () => {
    renderTable('/', { persistInUrl: false, pageSize: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(rowNames()).toEqual(['Printer A']);
    await choose(/Kind$/, 'Lasers');
    expect(rowNames()).toEqual(['Laser A']);
    expect(url()).toBe('');
  });

  it('marks the dropdown and its options for end-to-end tests', async () => {
    const { container } = renderTable();
    expect(container.querySelector('[data-cy="kind-filter"]')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Kind$/ }));
    expect(await screen.findByRole('option', { name: 'Printers' })).toHaveAttribute('data-cy', 'kind-filter-printer');
  });
});

function ServerTable(props: { onState: (state: DataTableState) => void }) {
  const state = useTableUrlState({ filters: [kindFilter] });
  props.onState(state);
  return (
    <DataTable<Machine>
      aria-label="Machines"
      columns={columns}
      rows={machines}
      mode="server"
      state={state}
      totalItems={30}
      pageSize={10}
      filters={[kindFilter]}
    />
  );
}

describe('DataTable filters in server mode', () => {
  it('reports the filter value through the state and goes back to page 1 on a change', async () => {
    const onState = vi.fn();
    render(
      <MemoryRouter initialEntries={['/?page=3&kind=printer']}>
        <ServerTable onState={onState} />
        <Location />
      </MemoryRouter>,
    );
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3, filters: { kind: 'printer' } }));

    await choose(/Kind$/, 'Lasers');
    expect(url()).toBe('?kind=laser');
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, filters: { kind: 'laser' } }));
  });

  it('clears the search and the filters from a later page back to page 1', () => {
    const onState = vi.fn();
    render(
      <MemoryRouter initialEntries={['/?page=3&kind=printer&q=x']}>
        <ServerTable onState={onState} />
        <Location />
      </MemoryRouter>,
    );
    act(() => onState.mock.lastCall?.[0].clearSearchAndFilters());
    expect(url()).toBe('');
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, query: '', filters: { kind: 'all' } }));
  });
});

/** A custom filter editor that keeps its value in its own URL param, like the user management filter builder. */
function OwnerEditor() {
  const [params, setParams] = useSearchParams();
  return (
    <button
      type="button"
      onClick={() =>
        setParams((current) => {
          const next = new URLSearchParams(current);
          next.set('owner', 'ada');
          return next;
        })
      }
    >
      Owner: {params.get('owner') ?? 'anyone'}
    </button>
  );
}

function CustomFilterTable(props: { onClear: () => void }) {
  const [params] = useSearchParams();
  const owner = params.get('owner');
  return (
    <DataTable<Machine>
      aria-label="Machines"
      columns={columns}
      rows={owner ? [] : machines}
      search
      filters={[
        {
          kind: 'custom',
          id: 'owner',
          content: <OwnerEditor />,
          isActive: owner !== null,
          onClear: props.onClear,
          clearUrlParams: (search) => search.delete('owner'),
        },
      ]}
    />
  );
}

describe('DataTable custom filters', () => {
  it('renders the editor and clears its URL params with the search in one change', async () => {
    const onClear = vi.fn();
    render(
      <MemoryRouter initialEntries={['/?q=laser&keep=1']}>
        <CustomFilterTable onClear={onClear} />
        <Location />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Owner: anyone' }));
    expect(url()).toBe('?q=laser&keep=1&owner=ada');
    expect(screen.getByText('No entries match your search and filters')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    // Search and filter params go in one change; the page's other params stay.
    expect(url()).toBe('?keep=1');
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Owner: anyone' })).toBeInTheDocument();
  });
});

describe('DataTable small-screen content', () => {
  it('adds the small-screen content while there are rows and shows the table states without them', () => {
    renderTable('/', { smallScreenContent: <p>Machine cards</p> });
    expect(screen.getByText('Machine cards')).toBeInTheDocument();
    expect(screen.getByRole('grid').closest('.hidden')).not.toBeNull();
    cleanup();

    renderTable('/', { rows: [], emptyMessage: 'No machines yet', smallScreenContent: <p>Machine cards</p> });
    expect(screen.queryByText('Machine cards')).toBeNull();
    expect(screen.getByText('No machines yet')).toBeInTheDocument();
  });
});
