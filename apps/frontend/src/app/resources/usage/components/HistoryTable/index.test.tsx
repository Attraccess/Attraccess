import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { failedQuery } from '../../../../../test-utils/failedQuery';
import { HistoryTable } from '.';

const state = vi.hoisted(() => ({
  resource: undefined as object | undefined,
  history: undefined as object | undefined,
}));
vi.mock('@attraccess/react-query-client', () => ({
  ResourceType: { MACHINE: 'machine', DOOR: 'door' },
  ResourceUsageAction: {},
  useGetOneResourceById: () => state.resource,
  // Waits for the resource, so it is neither loading nor failed here.
  useResourceUsageGetHistory: () =>
    state.history ?? { data: undefined, isPending: true, isLoading: false, refetch: vi.fn() },
  UseResourceUsageGetHistoryKeyFn: () => ['history'],
  useResourceUsageGetSessionKey: 'session',
}));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../../../../utils/live-updates', () => ({ useLiveUpdates: vi.fn() }));
vi.mock('../../../operatingDuration', () => ({
  useOperatingDuration: () => ({ data: undefined }),
  attributedOperatingDurationForUsage: () => undefined,
}));
vi.mock('../../../../../components/projectsSelect/index', () => ({ ProjectsSelect: () => null }));
afterEach(() => {
  cleanup();
  state.history = undefined;
});

const table = () => (
  <HistoryTable
    resourceId={7}
    canUpdateResources={false}
    onSessionClick={vi.fn()}
    projectPlaceholder="-"
    resolveProjectId={() => null}
    updatingSessionIds={{}}
    onProjectChange={vi.fn()}
    canViewOperatingDuration={false}
  />
);

it('stops loading and offers a retry when the resource cannot be loaded, then shows the history', () => {
  state.resource = { data: undefined, isLoading: true };
  const view = render(table(), { wrapper: MemoryRouter });
  expect(screen.getByRole('progressbar')).toBeTruthy();
  const failure = failedQuery();
  state.resource = failure;
  view.rerender(table());
  expect(screen.getByText('Error loading usage history. Please try again.')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();

  state.resource = { data: { id: 7, type: 'machine' } };
  view.rerender(table());
  expect(screen.queryByText('Error loading usage history. Please try again.')).toBeNull();
  expect(screen.getAllByRole('columnheader').length).toBeGreaterThan(1);
});

it('offers a retry when the history cannot be loaded', () => {
  state.resource = { data: { id: 7, type: 'machine' } };
  const failure = failedQuery();
  state.history = failure;
  render(table(), { wrapper: MemoryRouter });
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByText('Error loading usage history. Please try again.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
});

it('keeps the rows after a failed refresh, and says that they may be out of date', () => {
  state.resource = { data: { id: 7, type: 'machine' } };
  state.history = failedQuery({ data: { data: [{ id: 1, startTime: '2026-01-01T10:00:00.000Z' }], total: 1 } });
  render(table(), { wrapper: MemoryRouter });
  expect(screen.getByRole('alert').textContent).toContain(
    'The usage history could not be reloaded. The list may be out of date.',
  );
  expect(screen.getAllByRole('row')).toHaveLength(2);
});
