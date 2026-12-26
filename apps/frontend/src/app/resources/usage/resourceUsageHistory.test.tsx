import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { withoutPlaceholderData } from '../../../test-utils/withoutPlaceholderData';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceUsageHistory } from './resourceUsageHistory';
import type { ResourceUsage } from '@attraccess/react-query-client';
import { useUsageSessionProject } from './hooks/useUsageSessionProject';
const state = vi.hoisted(() => ({
  permitted: true,
  type: 'machine',
  error: undefined as Error | undefined,
  rows: [] as unknown[],
  query: vi.fn(),
  update: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  live: undefined as
    { topic: string; resourceId: number; onUpdate: (data: { eventType?: string }) => void } | undefined,
  callbacks: undefined as
    | {
        onSuccess: (usage: unknown) => void;
        onError: (error: Error, variables: { path: { resourceId: number; usageId: number } }) => void;
        onSettled: (
          data: unknown,
          error: unknown,
          variables?: { path: { resourceId: number; usageId: number } },
        ) => void;
      }
    | undefined,
}));
vi.mock('@attraccess/react-query-client', () => ({
  ResourceType: { MACHINE: 'machine', DOOR: 'door' },
  ResourceUsageAction: {
    USAGE: 'usage',
    DOOR_LOCK: 'door.lock',
    DOOR_UNLOCK: 'door.unlock',
    DOOR_UNLATCH: 'door.unlatch',
  },
  useResourceUsageGetHistory: (...args: unknown[]) => {
    state.query(...withoutPlaceholderData(args));
    return state.error
      ? { data: undefined, error: state.error, isError: true }
      : { data: { total: 12, data: state.rows }, error: null, isError: false };
  },
  useGetOneResourceById: () => ({ data: { id: 7, type: state.type } }),
  UseResourceUsageGetHistoryKeyFn: (input: unknown) => ['history', input],
  UseResourceUsageGetSessionKeyFn: (input: unknown) => ['session', input],
  UseResourceUsageGetActiveSessionKeyFn: (input: unknown) => ['active', input],
  useGetProjectUsageStatsKey: 'project-stats',
  useResourceUsageGetSessionKey: 'single-session',
  useGetProjectUsageHistoryKey: 'project-history',
  useResourceUsageUpdateSessionProject: (_mutationKey: unknown, callbacks: typeof state.callbacks) => {
    state.callbacks = callbacks;
    return { mutate: state.update };
  },
}));
vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (subscription: typeof state.live) => {
    state.live = subscription;
  },
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 3 }, hasPermission: () => state.permitted }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.toastError }),
}));
vi.mock('@tanstack/react-query', () => ({
  keepPreviousData: 'keep-previous-data',
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
}));
vi.mock('../operatingDuration', () => ({
  useCanViewOperatingDuration: () => true,
  useOperatingDuration: () => ({ data: undefined }),
  attributedOperatingDurationForUsage: () => 60000,
}));
vi.mock('../../../components/projectsSelect', () => ({
  ProjectsSelect: ({
    value,
    onChange,
    isDisabled,
    selectedProject,
  }: {
    value?: number;
    onChange: (value?: number) => void;
    isDisabled: boolean;
    selectedProject?: { id: number; name: string } | null;
  }) => (
    <select
      aria-label="Session project"
      data-selected-project={selectedProject?.name}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value ? Number(event.target.value) : undefined)}
      disabled={isDisabled}
    >
      <option value="">No project</option>
      <option value="4">Old project</option>
      <option value="5">New project</option>
    </select>
  ),
}));
vi.mock('./components/UsageNotesModal', () => ({
  UsageNotesModal: ({ isOpen, onClose, usageId }: { isOpen: boolean; onClose: () => void; usageId: number | null }) =>
    isOpen ? (
      <div role="dialog">
        Session {usageId}
        <button onClick={onClose}>Close notes</button>
      </div>
    ) : null,
}));
beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps implementations; one test makes the stats refetch hang.
  state.invalidate.mockReset();
  state.permitted = true;
  state.type = 'machine';
  state.error = undefined;
  state.rows = [
    {
      id: 11,
      resourceId: 7,
      userId: 3,
      user: { id: 3, username: 'Alice' },
      usageAction: 'usage',
      startTime: '2026-09-01T10:00:00Z',
      endTime: '2026-09-01T11:00:00Z',
      usageInMinutes: 60,
      project: { id: 4, name: 'Old project' },
      startNotes: 'Clean before use',
    },
    {
      id: 12,
      userId: 8,
      user: { id: 8, username: 'Bob' },
      usageAction: 'usage',
      startTime: '2026-09-02T10:00:00Z',
      endTime: null,
      usageInMinutes: -1,
      project: { id: 4, name: 'Other project' },
    },
    { id: 13, usageAction: 'door.lock', startTime: '2026-09-03T10:00:00Z' },
  ];
});
afterEach(cleanup);
it('accepts refreshed project assignments after a failed table edit', () => {
  const { result } = renderHook(() => useUsageSessionProject(7));
  const session = state.rows[0] as ResourceUsage;
  act(() => result.current.handleProjectChange(session, 5));
  expect(result.current.resolveProjectId(session)).toBe(5);
  act(() => {
    state.callbacks?.onError(new Error('Offline'), { path: { resourceId: 7, usageId: 11 } });
    state.callbacks?.onSettled(undefined, undefined, { path: { resourceId: 7, usageId: 11 } });
  });
  expect(result.current.resolveProjectId(session)).toBe(4);
  // A successful edit from the independently loaded drawer refreshes the history data.
  const refreshedSession = { ...session, project: { id: 5, name: 'New project' } } as ResourceUsage;
  expect(result.current.resolveProjectId(refreshedSession)).toBe(5);
});
it('optimistically updates projects, rolls back failures and refreshes matching history and project queries', async () => {
  render(
    <MemoryRouter>
      <ResourceUsageHistory resourceId={7} />
    </MemoryRouter>,
  );
  const project = screen.getByRole('combobox', { name: 'Session project' });
  expect(project).toHaveValue('4');
  // The row hands its session's project to the picker, which names it without a request per row.
  expect(project).toHaveAttribute('data-selected-project', 'Old project');
  fireEvent.change(project, { target: { value: '4' } });
  expect(state.update).not.toHaveBeenCalled();
  fireEvent.change(project, { target: { value: '5' } });
  expect(state.update).toHaveBeenCalledWith({ path: { resourceId: 7, usageId: 11 }, body: { projectId: 5 } });
  expect(project).toHaveValue('5');
  expect(project).toBeDisabled();
  act(() => {
    state.callbacks?.onError(new Error('Offline'), { path: { resourceId: 7, usageId: 11 } });
    state.callbacks?.onSettled(undefined, undefined, { path: { resourceId: 7, usageId: 11 } });
  });
  expect(project).toHaveValue('4');
  expect(project).toBeEnabled();
  expect(state.toastError).toHaveBeenCalledWith({ title: 'Project update failed' });
  fireEvent.change(project, { target: { value: '' } });
  expect(state.update).toHaveBeenLastCalledWith({ path: { resourceId: 7, usageId: 11 }, body: { projectId: null } });
  await act(async () => {
    state.rows[0] = { ...(state.rows[0] as Record<string, unknown>), project: null };
    await state.callbacks?.onSuccess({ id: 11, project: null });
    state.callbacks?.onSettled(undefined, undefined, { path: { resourceId: 7, usageId: 11 } });
  });
  expect(project).toHaveValue('');
  expect(state.success).toHaveBeenCalledWith({ title: 'Project updated' });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project-history'] });
  // The project page's summary cards and charts read the project usage stats.
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project-stats'] });
  const predicate = state.invalidate.mock.calls.find(([filters]) => filters.predicate)?.[0].predicate;
  expect(predicate({ queryKey: ['history', { path: { resourceId: 7 }, query: { page: 2 } }] })).toBe(true);
  expect(predicate({ queryKey: ['history', { path: { resourceId: 8 } }] })).toBe(false);
  expect(predicate({ queryKey: ['other', { path: { resourceId: 7 } }] })).toBe(false);
  expect(predicate({ queryKey: ['history'] })).toBe(false);
  act(() => state.callbacks?.onSettled(undefined, undefined));
});
it('confirms a project change without waiting for the project stats refetch', async () => {
  const { result } = renderHook(() => useUsageSessionProject(7));
  const session = { id: 11, project: { id: 4, name: 'Old project' } } as ResourceUsage;
  act(() => result.current.handleProjectChange(session, 5));
  // Only the stats refetch never settles, as when the stats request hangs or keeps failing.
  state.invalidate.mockImplementation((filters: { queryKey?: unknown[] }) =>
    filters.queryKey?.[0] === 'project-stats' ? new Promise(() => undefined) : Promise.resolve(),
  );
  // Not awaited: if onSuccess waited for the stats, awaiting it here would hang the test instead of failing it.
  act(() => {
    void state.callbacks?.onSuccess({ id: 11, project: { id: 5, name: 'New project' } });
  });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project-stats'] });
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Project updated' }));
});
it('filters users, paginates and opens session notes from the real history table', async () => {
  render(
    <MemoryRouter>
      <ResourceUsageHistory resourceId={7} hideHeader />
    </MemoryRouter>,
  );
  expect(state.query).toHaveBeenCalledWith(
    { path: { resourceId: 7 }, query: { page: 1, limit: 5, userId: 3, sortBy: 'startTime', sortDirection: 'desc' } },
    undefined,
    {
      enabled: true,
    },
  );
  expect(screen.queryByRole('switch')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /Sessions of$/ }));
  await userEvent.click(await screen.findByRole('option', { name: 'All users' }));
  expect(state.query).toHaveBeenLastCalledWith(
    {
      path: { resourceId: 7 },
      query: { page: 1, limit: 5, userId: undefined, sortBy: 'startTime', sortDirection: 'desc' },
    },
    undefined,
    {
      enabled: true,
    },
  );
  fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  expect(state.query).toHaveBeenLastCalledWith(
    {
      path: { resourceId: 7 },
      query: { page: 2, limit: 5, userId: undefined, sortBy: 'startTime', sortDirection: 'desc' },
    },
    undefined,
    {
      enabled: true,
    },
  );
  fireEvent.click(screen.getByRole('columnheader', { name: 'Duration' }));
  expect(state.query).toHaveBeenLastCalledWith(
    {
      path: { resourceId: 7 },
      query: { page: 1, limit: 5, userId: undefined, sortBy: 'usageInMinutes', sortDirection: 'asc' },
    },
    undefined,
    {
      enabled: true,
    },
  );
  expect(screen.queryByText('Locked')).toBeNull();
  expect(screen.getByText('Other project')).toBeInTheDocument();
  const row = screen.getByRole('combobox').closest('tr')!;
  fireEvent.click(row);
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Session 11'));
  fireEvent.click(screen.getByText('Close notes'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('shows only door actions for doors and gates the all-users filter', () => {
  state.type = 'door';
  state.permitted = false;
  render(
    <MemoryRouter>
      <ResourceUsageHistory resourceId={7} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Locked')).toBeInTheDocument();
  expect(screen.queryByRole('combobox')).toBeNull();
});
it('offers "Sessions of" only with resources.update and ignores a shared all-users link without it', () => {
  state.permitted = false;
  render(
    <MemoryRouter initialEntries={['/?history.users=all']}>
      <ResourceUsageHistory resourceId={7} />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: /Sessions of$/ })).toBeNull();
  expect(state.query).toHaveBeenLastCalledWith(
    { path: { resourceId: 7 }, query: { page: 1, limit: 5, userId: 3, sortBy: 'startTime', sortDirection: 'desc' } },
    undefined,
    { enabled: true },
  );
  cleanup();

  state.permitted = true;
  render(
    <MemoryRouter initialEntries={['/?history.users=all']}>
      <ResourceUsageHistory resourceId={7} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: /Sessions of$/ })).toHaveTextContent('All users');
  expect(state.query).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: expect.objectContaining({ userId: undefined }) }),
    undefined,
    { enabled: true },
  );
});
it('reports history loading errors', () => {
  state.error = new Error('Offline');
  render(
    <MemoryRouter>
      <ResourceUsageHistory resourceId={7} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Error loading usage history. Please try again.')).toBeInTheDocument();
});
it.each(['resource.usage.project_switched', 'resource.usage.project_reassigned'])(
  'refreshes the history, an open session drawer and project usage after %s from elsewhere',
  (eventType) => {
    render(
      <MemoryRouter>
        <ResourceUsageHistory resourceId={7} />
      </MemoryRouter>,
    );
    expect(state.live).toMatchObject({ topic: 'resource', resourceId: 7 });

    state.live?.onUpdate({ eventType: 'resource.health_changed' });
    expect(state.invalidate).not.toHaveBeenCalled();

    state.live?.onUpdate({ eventType });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['history'] });
    // The drawer reads its one session by a query of its own.
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['single-session'] });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project-history'] });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['project-stats'] });
  },
);
it.each(['resource.usage.session_started', 'resource.usage.session_ended', 'resource.usage.session_taken_over'])(
  "refreshes only this machine's history and open session drawer after %s from elsewhere",
  (eventType) => {
    render(
      <MemoryRouter>
        <ResourceUsageHistory resourceId={7} />
      </MemoryRouter>,
    );

    state.live?.onUpdate({ eventType });
    expect(state.invalidate).toHaveBeenCalledTimes(2);
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['history', { path: { resourceId: 7 } }] });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['single-session', { path: { resourceId: 7 } }] });
  },
);
