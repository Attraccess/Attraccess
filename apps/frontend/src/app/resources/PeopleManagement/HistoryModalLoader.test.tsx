import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HistoryModalLoader } from './HistoryModalLoader';
import { failedQuery, retryingQuery } from '../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  resource: vi.fn(),
  group: vi.fn(),
  resourceFailure: undefined as object | undefined,
  groupFailure: undefined as object | undefined,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceIntroductionsGetHistory: (...args: unknown[]) => {
    state.resource(...args);
    return state.resourceFailure ?? { data: ['resource event'], isLoading: false };
  },
  useResourceGroupIntroductionsGetHistory: (...args: unknown[]) => {
    state.group(...args);
    return state.groupFailure ?? { data: undefined, isLoading: true };
  },
}));
vi.mock('../../../components/IntroductionsManagement/history', () => ({
  IntroductionHistoryModal: ({
    history,
    isLoading,
    error,
    isOpen,
    onClose,
  }: {
    history: unknown[];
    isLoading: boolean;
    error: { onRetry?: () => void } | null;
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <div>
        <output>{JSON.stringify({ history, isLoading })}</output>
        <button onClick={onClose}>Close history</button>
        {error && <button onClick={error.onRetry}>Retry history</button>}
      </div>
    ) : null,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.resourceFailure = undefined;
  state.groupFailure = undefined;
});
it('only enables the active resource history and forwards close', () => {
  const close = vi.fn();
  render(<HistoryModalLoader target={{ type: 'resource', id: 7 }} userId={3} isOpen onClose={close} />);
  expect(state.resource).toHaveBeenCalledWith({ path: { resourceId: 7, userId: 3 } }, undefined, { enabled: true });
  expect(state.group).toHaveBeenCalledWith({ path: { groupId: 7, userId: 3 } }, undefined, { enabled: false });
  expect(screen.getByRole('status')).toHaveTextContent('resource event');
  fireEvent.click(screen.getByText('Close history'));
  expect(close).toHaveBeenCalledOnce();
});
it('uses group loading and defaults missing history to an empty list', () => {
  render(<HistoryModalLoader target={{ type: 'group', id: 8 }} userId={4} isOpen onClose={vi.fn()} />);
  expect(state.resource).toHaveBeenCalledWith({ path: { resourceId: 8, userId: 4 } }, undefined, { enabled: false });
  expect(state.group).toHaveBeenCalledWith({ path: { groupId: 8, userId: 4 } }, undefined, { enabled: true });
  expect(screen.getByRole('status')).toHaveTextContent('{"history":[],"isLoading":true}');
});
it.each([
  { userId: 4, isOpen: false },
  { userId: 0, isOpen: true },
])('does not fetch with userId=$userId and isOpen=$isOpen', ({ userId, isOpen }) => {
  render(<HistoryModalLoader target={{ type: 'group', id: 8 }} userId={userId} isOpen={isOpen} onClose={vi.fn()} />);
  expect(state.resource).toHaveBeenCalledWith({ path: { resourceId: 8, userId } }, undefined, { enabled: false });
  expect(state.group).toHaveBeenCalledWith({ path: { groupId: 8, userId } }, undefined, { enabled: false });
  if (!isOpen) expect(screen.queryByRole('status')).toBeNull();
});

it.each(['resource', 'group'] as const)('hands the load error of the %s history and its retry to the table', (type) => {
  const resourceFailure = failedQuery();
  const groupFailure = failedQuery();
  Object.assign(state, { resourceFailure, groupFailure });
  render(<HistoryModalLoader target={{ type, id: 7 }} userId={3} isOpen onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Retry history'));
  expect(resourceFailure.refetch).toHaveBeenCalledTimes(type === 'resource' ? 1 : 0);
  expect(groupFailure.refetch).toHaveBeenCalledTimes(type === 'group' ? 1 : 0);
});

it('does not show one person’s load error for the next one', () => {
  state.resourceFailure = failedQuery();
  const history = (userId: number) => (
    <HistoryModalLoader target={{ type: 'resource', id: 7 }} userId={userId} isOpen onClose={vi.fn()} />
  );
  const view = render(history(3));
  expect(screen.getByText('Retry history')).toBeTruthy();
  state.resourceFailure = retryingQuery();
  view.rerender(history(4));
  expect(screen.queryByText('Retry history')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('"isLoading":true');
});
