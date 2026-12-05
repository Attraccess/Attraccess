import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecentSessionsCard } from './RecentSessionsCard';

const getHistory = vi.fn();
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceUsageGetHistory: (...args: unknown[]) => getHistory(...args),
}));

describe('RecentSessionsCard', () => {
  beforeEach(() => {
    getHistory.mockReset();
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
});
