import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-syntax -- Checks what the shared hook passes to the generated one.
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

/** What the hook decides for a query whose last answer had this status (undefined: it succeeded). */
function decide(option: 'refetchInterval' | 'refetchOnMount', status?: number) {
  const value = options()?.[option];
  if (typeof value !== 'function') return value;
  const error = status
    ? new ApiError({ method: 'GET', url: '/' }, { url: '/', ok: false, status, statusText: '', body: null }, 'refused')
    : null;
  return value({ state: { error } } as never);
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

  it('polls every 10 seconds only when asked to, and not after a 403', () => {
    renderHook(() => useResourceIntroducerNames(7));
    expect(decide('refetchInterval')).toBeUndefined();

    renderHook(() => useResourceIntroducerNames(7, { poll: true }));
    expect(decide('refetchInterval')).toBe(10000);
    expect(decide('refetchInterval', 500)).toBe(10000);
    expect(decide('refetchInterval', 403)).toBe(false);
  });

  it('asks again on mount except after a 403', () => {
    renderHook(() => useResourceIntroducerNames(7));
    expect(decide('refetchOnMount')).toBe(true);
    expect(decide('refetchOnMount', 500)).toBe(true);
    expect(decide('refetchOnMount', 403)).toBe(false);
  });

  it('reports loading only until the first answer or failure', () => {
    query.mockReturnValueOnce({ isLoading: true, isFetched: false } as never);
    expect(renderHook(() => useResourceIntroducerNames(7)).result.current.isLoading).toBe(true);

    query.mockReturnValueOnce({ isLoading: true, isFetched: true } as never);
    expect(renderHook(() => useResourceIntroducerNames(7)).result.current.isLoading).toBe(false);
  });
});
