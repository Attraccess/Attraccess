import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  UseFindMaintenancesKeyFn,
  UseGetResourceHealthKeyFn,
  UseGetResourceStatusKeyFn,
  UseResourceUsageGetActiveSessionKeyFn,
  useFindMaintenancesKey,
  useGetResourceHealthKey,
} from '@attraccess/react-query-client';
import { followResourceStatus } from './followResourceStatus';

const statusKey = (resourceId: number) => UseGetResourceStatusKeyFn({ path: { resourceId } });

function setup() {
  const queryClient = new QueryClient();
  const unsubscribe = followResourceStatus(queryClient);
  for (const resourceId of [1, 2]) {
    queryClient.setQueryData(statusKey(resourceId), { resourceId, status: 'free' });
  }
  const isStale = (resourceId: number) => queryClient.getQueryState(statusKey(resourceId))?.isInvalidated;
  return { queryClient, unsubscribe, isStale };
}

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

describe('followResourceStatus', () => {
  it('refreshes a resource status when its active session read is invalidated', async () => {
    const { queryClient, unsubscribe, isStale } = setup();
    cleanup = unsubscribe;
    queryClient.setQueryData(UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: 1 } }), {});

    await queryClient.invalidateQueries({
      queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: 1 } }),
    });

    expect(isStale(1)).toBe(true);
    expect(isStale(2)).toBe(false);
  });

  it('refreshes after a health entry is cleared (all health reads invalidated)', async () => {
    const { queryClient, unsubscribe, isStale } = setup();
    cleanup = unsubscribe;
    queryClient.setQueryData(UseGetResourceHealthKeyFn({ path: { resourceId: 2 } }), {});

    await queryClient.invalidateQueries({ queryKey: [useGetResourceHealthKey] });

    expect(isStale(2)).toBe(true);
    expect(isStale(1)).toBe(false);
  });

  it('refreshes after maintenance changes', async () => {
    const { queryClient, unsubscribe, isStale } = setup();
    cleanup = unsubscribe;
    queryClient.setQueryData(UseFindMaintenancesKeyFn({ path: { resourceId: 1 }, query: { includeActive: true } }), {});

    await queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });

    expect(isStale(1)).toBe(true);
  });

  it('ignores unrelated invalidations', async () => {
    const { queryClient, unsubscribe, isStale } = setup();
    cleanup = unsubscribe;
    queryClient.setQueryData(['SomethingElse', { path: { resourceId: 1 } }], {});

    await queryClient.invalidateQueries({ queryKey: ['SomethingElse'] });

    expect(isStale(1)).toBe(false);
  });
});
