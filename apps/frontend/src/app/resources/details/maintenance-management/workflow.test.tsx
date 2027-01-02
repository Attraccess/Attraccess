import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { withoutPlaceholderData } from '../../../../test-utils/withoutPlaceholderData';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MaintenanceManagement } from './index';
import { ResourceMaintenanceUpsertModal } from './upsert';
import { RequestMaintenanceButton } from './request';
import { failedQuery } from '../../../../test-utils/failedQuery';
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
const state = vi.hoisted(() => ({
  now: new Date('2026-09-01T10:00:00.000Z'),
  rows: [] as unknown[],
  query: vi.fn(),
  create: vi.fn(),
  request: vi.fn(),
  reset: vi.fn(),
  done: vi.fn(),
  invalidate: vi.fn(),
  error: undefined as Error | undefined,
  failure: undefined as object | undefined,
  licensed: true,
  licenseQuery: undefined as object | undefined,
  manager: false,
  callbacks: {} as Record<string, { onSuccess: () => void }>,
}));
vi.mock('../../../../hooks/useNow', () => ({ useNow: () => state.now }));
vi.mock('@tanstack/react-query', () => ({
  keepPreviousData: 'keep-previous-data',
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useFindMaintenances: (...args: unknown[]) => {
    state.query(...withoutPlaceholderData(args));
    return state.failure ?? { data: { data: state.rows } };
  },
  useFindMaintenancesKey: 'maintenances',
  useListMaintenanceRequestsKey: 'requests',
  useCreateMaintenance: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.create = callbacks;
    return { mutate: state.create, isPending: false, error: state.error };
  },
  useCreateMaintenanceRequest: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.request = callbacks;
    return { mutate: state.request, isPending: false, error: state.error, reset: state.reset };
  },
  useGetLicenseInformation: () =>
    state.licenseQuery ?? { data: { valid: true, modules: state.licensed ? ['maintenance'] : [] } },
  useCanManageMaintenance: () => ({ data: { canManage: state.manager } }),
}));
vi.mock('./mark-done', () => ({
  MarkDoneModal: ({ children, maintenanceId }: { children: (open: () => void) => ReactNode; maintenanceId: number }) =>
    children(() => state.done(maintenanceId)),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [
    {
      id: 1,
      startTime: '2026-08-31T10:00:00Z',
      endTime: null,
      reason: 'Active repair',
      createdByUser: { username: 'Technician' },
    },
    {
      id: 2,
      startTime: '2026-08-01T10:00:00Z',
      endTime: '2026-08-02T10:00:00Z',
      reason: 'Completed repair',
      completedByUser: { username: 'Maintainer' },
      completedAt: '2026-08-02T10:00:00Z',
    },
    { id: 3, startTime: '2026-09-02T10:00:00Z', endTime: '2026-09-03T10:00:00Z', reason: 'Future service' },
  ];
  state.error = undefined;
  state.failure = undefined;
  state.licensed = true;
  state.licenseQuery = undefined;
  state.manager = false;
  state.callbacks = {};
});
afterEach(cleanup);
it.each(['card', 'flat'] as const)(
  'offers Mark as done on an unfinished maintenance whose expected end has passed (%s)',
  async (variant) => {
    state.rows = [
      { id: 4, startTime: '2026-08-30T10:00:00Z', endTime: '2026-08-31T10:00:00Z', reason: 'Overdue repair' },
    ];
    render(
      <MemoryRouter>
        <MaintenanceManagement resourceId={7} variant={variant} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Overdue')).toBeTruthy();
    if (variant === 'flat') fireEvent.click(screen.getByRole('button', { name: 'Mark as done' }));
    else {
      await userEvent.click(screen.getByRole('button', { name: 'Actions for Overdue repair' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Mark as done' }));
    }
    expect(state.done).toHaveBeenCalledWith(4);
  },
);
it.each(['card', 'flat'] as const)(
  'renders active, past and upcoming maintenance in %s mode and filters history',
  async (variant) => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<MaintenanceManagement resourceId={7} variant={variant} />} />
          <Route path="/resources/7/maintenance" element={<p>Maintenance hub</p>} />
        </Routes>
      </MemoryRouter>,
    );
    for (const reason of ['Active repair', 'Completed repair', 'Future service'])
      expect(screen.getByText(reason)).toBeTruthy();
    expect(state.query).toHaveBeenCalledWith(
      {
        path: { resourceId: 7 },
        query: {
          includePast: false,
          includeActive: true,
          includeUpcoming: true,
          page: 1,
          limit: 10,
          sortBy: 'startTime',
          sortDirection: 'asc',
        },
      },
      undefined,
      { refetchInterval: 10000 },
    );
    if (variant === 'flat') {
      // The compact list is not a table and keeps its switch; it sets the same filter.
      fireEvent.click(screen.getByRole('switch', { name: 'Show past maintenance' }));
    } else {
      expect(screen.queryByRole('switch')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: /Past maintenance$/ }));
      await userEvent.click(await screen.findByRole('option', { name: 'Show' }));
    }
    expect(state.query).toHaveBeenLastCalledWith(
      {
        path: { resourceId: 7 },
        query: {
          includePast: true,
          includeActive: true,
          includeUpcoming: true,
          page: 1,
          limit: 10,
          sortBy: 'startTime',
          sortDirection: 'asc',
        },
      },
      undefined,
      { refetchInterval: 10000 },
    );
    // Reasons are shown translated, so a server search over the stored text could not find them.
    expect(screen.queryByRole('searchbox')).toBeNull();
    if (variant === 'flat') {
      expect(screen.getAllByRole('button', { name: 'Mark as done' })).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Mark as done' }));
    } else {
      expect(screen.getAllByRole('button', { name: /^Actions for/ })).toHaveLength(1);
      await userEvent.click(screen.getByRole('button', { name: 'Actions for Active repair' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Mark as done' }));
    }
    expect(state.done).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Manage maintenance' }));
    expect(await screen.findByText('Maintenance hub')).toBeTruthy();
  },
);
it.each([false, true])('creates a maintenance period with optional end time (%s)', async (withEnd) => {
  render(
    <MemoryRouter>
      <ResourceMaintenanceUpsertModal resourceId={7}>
        {(open) => <button onClick={open}>New period</button>}
      </ResourceMaintenanceUpsertModal>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('New period'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Replace filter' } });
  if (withEnd) fireEvent.click(screen.getByRole('switch', { name: 'Expected end known?' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const [variables, callbacks] = state.create.mock.calls[0];
  expect(variables).toEqual({
    path: { resourceId: 7 },
    body: {
      startTime: '2026-09-01T10:00:00.000Z',
      endTime: withEnd ? '2026-09-01T10:00:00.000Z' : undefined,
      reason: 'Replace filter',
    },
  });
  act(() => {
    state.callbacks.create.onSuccess();
    callbacks.onSuccess();
  });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['maintenances'] });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('validates requests, trims the reason and resets after success closes', async () => {
  render(<RequestMaintenanceButton resourceId={7} />);
  fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  const reason = screen.getByPlaceholderText('e.g. The emergency stop button is stuck');
  fireEvent.change(reason, { target: { value: ' x ' } });
  expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
  fireEvent.change(reason, { target: { value: '  Emergency stop stuck  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
  expect(state.request).toHaveBeenCalledWith({ path: { resourceId: 7 }, body: { reason: 'Emergency stop stuck' } });
  act(() => state.callbacks.request.onSuccess());
  expect(screen.getByText('Thanks for the heads-up')).toBeTruthy();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['requests'] });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.reset).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByPlaceholderText('e.g. The emergency stop button is stuck')).toHaveValue('');
});
it('gates reports by license and management access, and supports custom triggers and request errors', () => {
  state.licensed = false;
  let view = render(<RequestMaintenanceButton resourceId={7} />);
  expect(screen.queryByRole('button')).toBeNull();
  view.unmount();
  state.licensed = true;
  state.manager = true;
  view = render(<RequestMaintenanceButton resourceId={7} />);
  expect(screen.queryByRole('button')).toBeNull();
  view.unmount();
  state.manager = false;
  state.error = new Error('Unavailable');
  render(
    <RequestMaintenanceButton resourceId={7}>
      {(open) => <button onClick={open}>Report issue</button>}
    </RequestMaintenanceButton>,
  );
  fireEvent.click(screen.getByText('Report issue'));
  expect(screen.getByText('Unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(state.request).not.toHaveBeenCalled();
  expect(state.reset).toHaveBeenCalledOnce();
});
it.each([
  ['an invalid license that lists maintenance', { data: { valid: false, modules: ['maintenance'] } }],
  [
    'a license that failed to load',
    { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' },
  ],
])('offers no report for %s', (_name, licenseQuery) => {
  state.licenseQuery = licenseQuery;
  render(<RequestMaintenanceButton resourceId={7} />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('shows that the maintenances could not be loaded, with a retry', () => {
  const failure = failedQuery();
  state.failure = failure;
  render(
    <MemoryRouter>
      <MaintenanceManagement resourceId={7} />
    </MemoryRouter>,
  );
  expect(screen.getByText('The maintenance periods could not be loaded.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
});
