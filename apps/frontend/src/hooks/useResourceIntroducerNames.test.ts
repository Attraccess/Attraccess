import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, useResourceIntroducersGetNames } from '@attraccess/react-query-client';
import { useResourceIntroducerNames } from './useResourceIntroducerNames';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('./useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.includes(permission) }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useResourceIntroducersGetNames: vi.fn(() => ({ data: undefined, isLoading: false, isFetched: false })),
}));

const query = vi.mocked(useResourceIntroducersGetNames);
const options = () => query.mock.lastCall?.[2];

function refreshInterval(status?: number) {
  const interval = options()?.refetchInterval;
  if (typeof interval !== 'function') return interval;
  const error = status
    ? new ApiError({ method: 'GET', url: '/' }, { url: '/', ok: false, status, statusText: '', body: null }, 'refused')
    : null;
  return interval({ state: { error } } as never);
}

describe('useResourceIntroducerNames', () => {
  beforeEach(() => {
    auth.permissions = [];
  });

  it.each([
    [[], false],
    [['resources.update'], false],
    [['resources.read'], true],
  ])('requests the names only with resources.read (%j)', (permissions, enabled) => {
    auth.permissions = permissions;

    renderHook(() => useResourceIntroducerNames(7));

    expect(query).toHaveBeenLastCalledWith({ path: { resourceId: 7 } }, undefined, expect.anything());
    expect(options()).toMatchObject({ enabled, retryOnMount: false });
  });

  it('refreshes every 10 seconds only when asked to, and not after a 403', () => {
    renderHook(() => useResourceIntroducerNames(7));
    expect(refreshInterval()).toBeUndefined();

    renderHook(() => useResourceIntroducerNames(7, { refresh: true }));
    expect(refreshInterval()).toBe(10000);
    expect(refreshInterval(500)).toBe(10000);
    expect(refreshInterval(403)).toBe(false);
  });

  it('reports loading only until the first answer or failure', () => {
    query.mockReturnValueOnce({ isLoading: true, isFetched: false } as never);
    expect(renderHook(() => useResourceIntroducerNames(7)).result.current.isLoading).toBe(true);

    query.mockReturnValueOnce({ isLoading: true, isFetched: true } as never);
    expect(renderHook(() => useResourceIntroducerNames(7)).result.current.isLoading).toBe(false);
  });
});
