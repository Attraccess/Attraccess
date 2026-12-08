import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecentSessionsCard } from './RecentSessionsCard';

const getHistory = vi.fn();
const invalidateQueries = vi.fn();
const live = vi.hoisted(() => ({
  subscription: undefined as
    | { topic: string; resourceId: number; onUpdate: (event: { eventType?: string }) => void }
    | undefined,
}));
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceUsageGetHistory: (...args: unknown[]) => getHistory(...args),
  UseResourceUsageGetHistoryKeyFn: (input: unknown) => ['history', input],
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock('../../../../utils/live-updates', () => ({
  useLiveUpdates: (subscription: typeof live.subscription) => {
    live.subscription = subscription;
  },
}));

describe('RecentSessionsCard', () => {
  beforeEach(() => {
    getHistory.mockReset();
    invalidateQueries.mockReset();
    getHistory.mockReturnValue({ data: { data: [] }, isLoading: false });
  });

  it('lists only the viewer own sessions', () => {
    render(<RecentSessionsCard resourceId={6} />, { wrapper: MemoryRouter });
    expect(getHistory).toHaveBeenCalledWith(
      { path: { resourceId: 6 }, query: { page: 1, limit: 3, userId: 7 } },
      undefined,
      { enabled: true },
    );
    expect(screen.getByText('Your recent sessions')).toBeInTheDocument();
  });

  it('says the viewer has not used the resource, not that nobody has', () => {
    render(<RecentSessionsCard resourceId={6} />, { wrapper: MemoryRouter });
    expect(screen.getByText("You haven't used this resource yet.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all →' })).toHaveAttribute('href', '/resources/6/history');
  });

  it.each([
    'resource.usage.session_started',
    'resource.usage.session_ended',
    'resource.usage.session_taken_over',
    'resource.usage.project_reassigned',
  ])('refetches this resource sessions after %s from elsewhere', (eventType) => {
    render(<RecentSessionsCard resourceId={6} />, { wrapper: MemoryRouter });
    expect(live.subscription).toMatchObject({ topic: 'resource', resourceId: 6 });

    live.subscription?.onUpdate({ eventType: 'resource.health_changed' });
    expect(invalidateQueries).not.toHaveBeenCalled();

    live.subscription?.onUpdate({ eventType });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['history', { path: { resourceId: 6 } }] });
  });
});
