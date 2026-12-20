// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button, Link, RouterProvider } from '@heroui/react';
import { PencilIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link as RouterLink, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabeledSwitch } from '../LabeledSwitch';
import { TableRowActions } from '../table-row-actions/TableRowActions';
import { DataTable } from './DataTable';
import type { DataTableProps } from './DataTableProps';
import type { DataTableColumn } from './types';

interface Machine {
  id: number;
  name: string;
}

const machines: Machine[] = [
  { id: 1, name: 'Laser' },
  { id: 2, name: 'Drill' },
];

const onEdit = vi.fn();
const onDelete = vi.fn();
const onButton = vi.fn();
const onSwitch = vi.fn();
const onRowAction = vi.fn();
const onNativeButton = vi.fn();

const columns: DataTableColumn<Machine>[] = [
  { id: 'name', header: 'Name', isRowHeader: true, cell: (row) => row.name },
  {
    id: 'controls',
    header: 'Controls',
    cell: (row) => (
      <div>
        <Button size="sm" onPress={() => onButton(row.id)}>
          {`Ping ${row.name}`}
        </Button>
        <LabeledSwitch aria-label={`Enable ${row.name}`} onChange={(value) => onSwitch(row.id, value)} />
        <Link href={`/docs/${row.id}`}>{`Docs ${row.name}`}</Link>
        <RouterLink to={`/guides/${row.id}`}>{`Guide ${row.name}`}</RouterLink>
        <button type="button" onClick={() => onNativeButton(row.id)}>{`Native ${row.name}`}</button>
      </div>
    ),
  },
  {
    id: 'actions',
    header: 'Actions',
    isActions: true,
    cell: (row) => (
      <TableRowActions
        itemName={row.name}
        actions={[
          { key: 'edit', label: 'Edit', icon: PencilIcon, onPress: () => onEdit(row.id) },
          {
            key: 'delete',
            label: 'Delete',
            icon: Trash2Icon,
            tone: 'danger',
            onPress: () => onDelete(row.id),
            confirm: { title: `Delete ${row.name}?`, message: 'This cannot be undone.' },
          },
        ]}
      />
    ),
  },
];

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

/** react-aria navigates through HeroUI's `RouterProvider`, as the app sets it up around its routes. */
function HeroUIRouter({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return <RouterProvider navigate={navigate}>{children}</RouterProvider>;
}

function renderTable(props: Partial<DataTableProps<Machine>>) {
  return render(
    <MemoryRouter initialEntries={['/machines']}>
      <HeroUIRouter>
        <DataTable<Machine> aria-label="Machines" columns={columns} rows={machines} {...props} />
        <Location />
      </HeroUIRouter>
    </MemoryRouter>,
  );
}

const location = () => screen.getByTestId('location').textContent;
const row = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const machineHref = (machine: Machine) => `/machines/${machine.id}`;

/**
 * Activates a control in a cell from the keyboard, as a browser does: Enter or Space, then the click the browser sends
 * for it (`detail` 0, which react-aria takes for a screen reader's or keyboard's click). react-aria moves a programmatic
 * focus inside a row to the row, so the events are sent to the control directly.
 */
function activateFromKeyboard(element: HTMLElement, key: string) {
  const events = [
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }),
    new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }),
  ];
  act(() => events.forEach((event) => element.dispatchEvent(event)));
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DataTable row links', () => {
  it('opens a row’s page from a click on any of its cells', async () => {
    renderTable({ getRowHref: machineHref });
    await userEvent.click(screen.getByText('Drill'));
    expect(location()).toBe('/machines/2');
  });

  it('opens a row’s page with Enter on the focused row', async () => {
    renderTable({ getRowHref: machineHref });
    act(() => row('Laser').focus());
    await userEvent.keyboard('{Enter}');
    expect(location()).toBe('/machines/1');
  });

  it('gives only rows with a link or an action the pointer cursor', async () => {
    renderTable({ getRowHref: (machine) => (machine.id === 1 ? machineHref(machine) : undefined) });
    expect(row('Laser')).toHaveClass('cursor-pointer');
    expect(row('Drill')).not.toHaveClass('cursor-pointer');

    await userEvent.click(screen.getByText('Drill'));
    expect(location()).toBe('/machines');
  });

  it('keeps plain rows without a pointer', () => {
    renderTable({ rowProps: () => ({ className: 'border-l-8' }) });
    expect(row('Laser')).toHaveClass('border-l-8');
    expect(row('Laser')).not.toHaveClass('cursor-pointer');
  });

  it('runs rowProps.onAction on a click and on Enter', async () => {
    const onAction = vi.fn();
    renderTable({ rowProps: (machine) => ({ onAction: () => onAction(machine.id) }) });
    expect(row('Laser')).toHaveClass('cursor-pointer');

    await userEvent.click(screen.getByText('Drill'));
    expect(onAction).toHaveBeenLastCalledWith(2);

    act(() => row('Laser').focus());
    await userEvent.keyboard('{Enter}');
    expect(onAction).toHaveBeenLastCalledWith(1);
    expect(location()).toBe('/machines');
  });

  it('uses only the link of a row that also has an onAction, and warns about it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onAction = vi.fn();
    renderTable({ getRowHref: machineHref, rowProps: () => ({ onAction }) });
    // Once per link, not again on each render.
    expect(warn).toHaveBeenCalledTimes(machines.length);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only the href is used'));

    await userEvent.click(screen.getByText('Laser'));
    expect(location()).toBe('/machines/1');
    expect(onAction).not.toHaveBeenCalled();
  });

  describe.each([
    ['a link', { getRowHref: machineHref }],
    ['an action', { rowProps: () => ({ onAction: () => onRowAction() }) }],
  ] as const)('in a row with %s', (_, props) => {
    const rowWasOpened = () => location() !== '/machines' || onRowAction.mock.calls.length > 0;

    it('opens and uses the ⋮ menu without opening the row', async () => {
      renderTable(props);
      await userEvent.click(screen.getByRole('button', { name: 'Actions for Laser' }));
      await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Edit' }));
      expect(onEdit).toHaveBeenCalledWith(1);

      await userEvent.click(screen.getByRole('button', { name: 'Actions for Laser' }));
      await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Delete' }));
      await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /cancel/i }));
      expect(onDelete).not.toHaveBeenCalled();
      expect(rowWasOpened()).toBe(false);
    });

    it('reopens the ⋮ menu with Enter after it closed, without opening the row', async () => {
      renderTable(props);
      const trigger = screen.getByRole('button', { name: 'Actions for Laser' });
      await userEvent.click(trigger);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(trigger).toHaveFocus());

      await userEvent.keyboard('{Enter}');
      expect(await screen.findByRole('menu')).toBeInTheDocument();
      expect(rowWasOpened()).toBe(false);
    });

    it('runs only the control in a cell: a button, a switch and a link', async () => {
      renderTable(props);
      await userEvent.click(screen.getByRole('button', { name: 'Ping Laser' }));
      expect(onButton).toHaveBeenCalledWith(1);
      await userEvent.click(row('Laser').querySelector('[data-slot="switch-control"]') as HTMLElement);
      expect(onSwitch).toHaveBeenCalledWith(1, true);
      expect(rowWasOpened()).toBe(false);

      await userEvent.click(screen.getByRole('link', { name: 'Docs Laser' }));
      expect(location()).toBe('/docs/1');
      expect(onRowAction).not.toHaveBeenCalled();
    });

    it('runs a native button in a cell without opening the row', async () => {
      renderTable(props);
      await userEvent.click(screen.getByRole('button', { name: 'Native Laser' }));
      expect(onNativeButton).toHaveBeenCalledWith(1);
      expect(rowWasOpened()).toBe(false);
    });

    it('follows a plain link in a cell without opening the row', async () => {
      renderTable(props);
      await userEvent.click(screen.getByRole('link', { name: 'Guide Laser' }));
      expect(location()).toBe('/guides/1');
      expect(onRowAction).not.toHaveBeenCalled();
    });

    it('follows a plain link activated from the keyboard without opening the row', () => {
      renderTable(props);
      activateFromKeyboard(screen.getByRole('link', { name: 'Guide Laser' }), 'Enter');
      expect(location()).toBe('/guides/1');
      expect(onRowAction).not.toHaveBeenCalled();
    });

    it('runs a native button activated from the keyboard without opening the row', () => {
      renderTable(props);
      for (const key of ['Enter', ' ']) {
        activateFromKeyboard(screen.getByRole('button', { name: 'Native Laser' }), key);
      }
      expect(onNativeButton).toHaveBeenCalledTimes(2);
      expect(rowWasOpened()).toBe(false);
    });

    it('lets the browser open a plain link in a cell in a new tab on a modified click', () => {
      renderTable(props);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });
      screen.getByRole('link', { name: 'Guide Laser' }).dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
      expect(rowWasOpened()).toBe(false);
    });
  });

  it('treats an href in rowProps as the row’s link and drops its onAction', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onAction = vi.fn();
    renderTable({ rowProps: (machine) => ({ href: machineHref(machine), onAction }) });
    expect(row('Drill')).toHaveAttribute('data-row-href', '/machines/2');

    await userEvent.click(screen.getByText('Drill'));
    expect(location()).toBe('/machines/2');
    expect(onAction).not.toHaveBeenCalled();
  });

  it('keeps a className function from rowProps next to the pointer cursor', () => {
    renderTable({ getRowHref: machineHref, rowProps: () => ({ className: () => 'border-l-8' }) });
    expect(row('Laser')).toHaveClass('border-l-8', 'cursor-pointer');
  });

  it('keeps typeahead on rows working through the cell wrapper', async () => {
    renderTable({ getRowHref: machineHref });
    act(() => row('Laser').focus());
    await userEvent.keyboard('d');
    expect(row('Drill')).toHaveFocus();
    expect(location()).toBe('/machines');
  });

  describe('middle click', () => {
    it('opens a row’s link in a new tab', () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      renderTable({ getRowHref: machineHref });
      const cell = screen.getByText('Drill');

      const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 });
      cell.dispatchEvent(mouseDown);
      expect(mouseDown.defaultPrevented).toBe(true);

      fireEvent(cell, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
      expect(open).toHaveBeenCalledWith('/machines/2', '_blank', 'noopener');
      expect(location()).toBe('/machines');
    });

    it('leaves controls in a cell, rows without a link and other buttons alone', () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      renderTable({ getRowHref: (machine) => (machine.id === 1 ? machineHref(machine) : undefined) });

      fireEvent(
        screen.getByRole('button', { name: 'Ping Laser' }),
        new MouseEvent('auxclick', { bubbles: true, button: 1 }),
      );
      for (const name of ['Guide Laser', 'Docs Laser']) {
        const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 });
        screen.getByRole('link', { name }).dispatchEvent(mouseDown);
        expect(mouseDown.defaultPrevented).toBe(false);
        fireEvent(screen.getByRole('link', { name }), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
      }
      fireEvent(
        screen.getByRole('switch', { name: 'Enable Laser' }),
        new MouseEvent('auxclick', { bubbles: true, button: 1 }),
      );
      fireEvent(screen.getByText('Drill'), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
      fireEvent(screen.getByText('Laser'), new MouseEvent('auxclick', { bubbles: true, button: 2 }));
      expect(open).not.toHaveBeenCalled();
    });
  });
});
