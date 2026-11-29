// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Table, TableBody, TableCell, TableColumn, TableContent, TableHeader, TableRow } from '@heroui/react';
import { PencilIcon } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { TableActionsColumnHeader } from './TableActionsColumnHeader';
import { TableRowActions } from './TableRowActions';
import { PINNED_ACTIONS_CELL_CLASS, PINNED_ACTIONS_COLUMN_CLASS } from './pinnedActionsColumn';

afterEach(cleanup);

describe('pinned actions column', () => {
  it('keeps the actions header and cell at the right edge, the cell opaque and tinted with the row hover', () => {
    render(
      <Table>
        <TableContent aria-label="Machines">
          <TableHeader>
            <TableColumn isRowHeader>Name</TableColumn>
            <TableColumn className={PINNED_ACTIONS_COLUMN_CLASS}>
              <TableActionsColumnHeader />
            </TableColumn>
          </TableHeader>
          <TableBody>
            <TableRow id="laser">
              <TableCell>Laser</TableCell>
              <TableCell className={PINNED_ACTIONS_CELL_CLASS}>
                <TableRowActions itemName="Laser" actions={[{ key: 'edit', label: 'Edit', icon: PencilIcon }]} />
              </TableCell>
            </TableRow>
          </TableBody>
        </TableContent>
      </Table>,
    );

    const header = screen.getByRole('columnheader', { name: 'Actions' });
    const cell = screen.getByRole('button', { name: 'Actions for Laser' }).closest('td');
    for (const element of [header, cell]) expect(element).toHaveClass('sticky', 'right-0', 'z-10');
    // The header keeps the header colour; the cell is opaque, so the columns that scroll behind it stay hidden.
    expect(header).toHaveClass('bg-surface-secondary');
    expect(cell).toHaveClass(
      'bg-surface',
      '[tr:hover_&]:bg-[color-mix(in_srgb,var(--surface)_40%,var(--surface-secondary))]',
    );
  });
});
