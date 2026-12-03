import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Resource, ResourceUsage } from '@attraccess/react-query-client';
import { historyTableColumns } from './historyTableColumns';

const t = ((key: string) => key) as never;

describe('historyTableColumns', () => {
  it('prioritizes the compact supervisor column over end time on tablet widths and sorts by time and duration', () => {
    const columns = historyTableColumns(t, { type: 'machine' } as Resource, { showUser: true });

    expect(columns.map((column) => column.id)).toEqual([
      'user',
      'startTime',
      'endTime',
      'usageInMinutes',
      'project',
      'supervisor',
    ]);
    expect(columns.find((column) => column.id === 'endTime')?.className).toContain('hidden lg:table-cell');
    expect(columns.find((column) => column.id === 'supervisor')?.className).toContain('hidden md:table-cell');
    expect(columns.filter((column) => column.sortable).map((column) => column.id)).toEqual([
      'startTime',
      'endTime',
      'usageInMinutes',
    ]);
  });

  it('renders the supervisor as a mini user in machine history rows', () => {
    const supervisor = historyTableColumns(t, { type: 'machine' } as Resource, { showUser: false }).find(
      (column) => column.id === 'supervisor',
    );
    const cell = supervisor?.cell?.({ id: 1, supervisorUser: { id: 2, username: 'supervisor' } } as ResourceUsage);

    expect((cell as { props: { variant: string } }).props.variant).toBe('mini');
  });

  it.each([
    [true, 'rows.door.action.door.open'],
    [false, 'rows.door.action.door.unlock'],
  ])('labels a door unlock on an access-only door (%s) as %s', (accessOnly, label) => {
    const action = historyTableColumns(t, { type: 'door', accessOnly } as Resource, { showUser: false }).find(
      (column) => column.id === 'action',
    );
    render(<>{action?.cell?.({ id: 3, usageAction: 'door.unlock' } as ResourceUsage)}</>);

    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
