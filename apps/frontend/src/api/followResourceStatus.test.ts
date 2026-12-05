import { describe, expect, it } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import {
  UseFindMaintenancesKeyFn,
  UseGetResourceStatusKeyFn,
  UseResourceUsageGetActiveSessionKeyFn,
  useFindMaintenancesKey,
  useGetResourceHealthKey,
} from '@attraccess/react-query-client';
import { StatusFollowingQueryClient } from './followResourceStatus';
import { queryClient as appQueryClient } from './queryClient';

const statusKey = (resourceId: number) => UseGetResourceStatusKeyFn({ path: { resourceId } });
const activeSessionKey = (resourceId: number) => UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } });

function setup(queryClient: QueryClient = new StatusFollowingQueryClient()) {
  queryClient.clear();
  for (const resourceId of [1, 2]) {
    queryClient.setQueryData(statusKey(resourceId), { resourceId, status: 'free' });
  }
  const isStale = (resourceId: number) => queryClient.getQueryState(statusKey(resourceId))?.isInvalidated;
  return { queryClient, isStale };
}

describe('StatusFollowingQueryClient', () => {
  it("refreshes a resource's status when its active session read is invalidated", async () => {
    const { queryClient, isStale } = setup();
    queryClient.setQueryData(activeSessionKey(1), {});

    await queryClient.invalidateQueries({ queryKey: activeSessionKey(1) });

    expect(isStale(1)).toBe(true);
    expect(isStale(2)).toBe(false);
  });

  it('refreshes it even when the active session read is not cached (ending a session from the list banner)', async () => {
    const { queryClient, isStale } = setup();

    await queryClient.invalidateQueries({ queryKey: activeSessionKey(1) });

    expect(isStale(1)).toBe(true);
    expect(isStale(2)).toBe(false);
  });

  it('refreshes it again when the active session read is already invalidated', async () => {
    const { queryClient, isStale } = setup();
    queryClient.setQueryData(activeSessionKey(1), {});
    await queryClient.invalidateQueries({ queryKey: activeSessionKey(1), refetchType: 'none' });
    queryClient.setQueryData(statusKey(1), { resourceId: 1, status: 'in_use' });

    await queryClient.invalidateQueries({ queryKey: activeSessionKey(1) });

    expect(isStale(1)).toBe(true);
  });

  it('refreshes it when the active session read is reset (ending a session on the detail page or a pin)', async () => {
    const { queryClient, isStale } = setup();
    queryClient.setQueryData(activeSessionKey(2), {});

    await queryClient.resetQueries({ queryKey: activeSessionKey(2) });

    expect(isStale(2)).toBe(true);
    expect(isStale(1)).toBe(false);
  });

  it('refreshes every status after all health reads are invalidated (health entry cleared)', async () => {
    const { queryClient, isStale } = setup();

    await queryClient.invalidateQueries({ queryKey: [useGetResourceHealthKey] });

    expect(isStale(1)).toBe(true);
    expect(isStale(2)).toBe(true);
  });

  it("refreshes a resource's status after its maintenance read is invalidated", async () => {
    const { queryClient, isStale } = setup();

    await queryClient.invalidateQueries({
      queryKey: UseFindMaintenancesKeyFn({ path: { resourceId: 1 }, query: { includeActive: true } }),
    });

    expect(isStale(1)).toBe(true);
    expect(isStale(2)).toBe(false);
  });

  it('ignores unrelated invalidations', async () => {
    const { queryClient, isStale } = setup();
    queryClient.setQueryData(['SomethingElse', { path: { resourceId: 1 } }], {});

    await queryClient.invalidateQueries({ queryKey: ['SomethingElse'] });
    await queryClient.invalidateQueries({ predicate: () => false });

    expect(isStale(1)).toBe(false);
  });

  it('is the app query client', async () => {
    const { queryClient, isStale } = setup(appQueryClient);

    await queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });

    expect(isStale(1)).toBe(true);
    queryClient.clear();
  });
});
