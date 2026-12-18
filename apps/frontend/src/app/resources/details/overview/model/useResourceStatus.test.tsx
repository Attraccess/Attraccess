import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useResourceStatus } from './useResourceStatus';

const state = vi.hoisted(() => ({
  active: undefined as unknown,
  maintenances: [] as unknown[],
  ready: true,
  modules: ['maintenance'] as string[] | undefined,
  valid: true,
  licenseFailed: false,
  readinessPending: false,
  maintenancePending: false,
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetOneResourceById: () => ({ data: { maxParallelSessions: 1 } }),
  useResourceUsageGetActiveSession: () => ({ data: state.active }),
  UseResourceUsageGetActiveSessionKeyFn: () => ['active'],
  useGetLicenseInformation: () =>
    state.licenseFailed
      ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
      : state.modules
        ? { data: { valid: state.valid, modules: state.modules }, isPending: false }
        : { data: undefined, isPending: true },
  // Like React Query 5: a disabled query without data stays pending.
  useFindMaintenances: (_options: unknown, _key: unknown, query: { enabled: boolean }) =>
    query.enabled && !state.maintenancePending
      ? { data: { data: state.maintenances }, isPending: false }
      : { data: undefined, isPending: true },
  useResourceUsageStartReadiness: () =>
    state.readinessPending
      ? { data: undefined, isPending: true }
      : { data: { ready: state.ready, reasons: [] }, isPending: false },
}));
vi.mock('../../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 }, isAuthenticated: true }) }));
vi.mock('../../../../../utils/live-updates', () => ({ useLiveUpdates: vi.fn() }));

const session = (userId: number) => ({ id: userId, userId, startTime: '2026-01-01T10:00:00Z' });
const maintenance = { id: 1, startTime: '2026-01-01T09:00:00Z', completedAt: null };

beforeEach(() => {
  state.maintenances = [];
  state.ready = true;
  state.modules = ['maintenance'];
  state.valid = true;
  state.licenseFailed = false;
  state.readinessPending = false;
  state.maintenancePending = false;
  state.active = { usage: null, usages: [], activeSessionCount: 0 };
});

describe('useResourceStatus', () => {
  it('keeps knowing about the own session while maintenance decides the state', () => {
    state.active = { usage: session(1), usages: [session(1)], activeSessionCount: 1 };
    state.maintenances = [maintenance];

    expect(renderHook(() => useResourceStatus(5)).result.current).toMatchObject({
      kind: 'maintenance',
      hasOwnSession: true,
    });
  });

  it('asks for maintenance only with the maintenance license module', () => {
    state.maintenances = [maintenance];
    state.modules = [];

    expect(renderHook(() => useResourceStatus(5)).result.current).toMatchObject({ kind: 'available' });
  });

  it("does not count someone else's session as the viewer's", () => {
    state.active = { usage: session(2), usages: [session(2)], activeSessionCount: 1 };

    expect(renderHook(() => useResourceStatus(5)).result.current).toMatchObject({
      kind: 'inUse',
      hasOwnSession: false,
    });
  });

  it('is blocked when the start is not ready and free otherwise', () => {
    state.ready = false;
    expect(renderHook(() => useResourceStatus(5)).result.current).toMatchObject({ kind: 'blocked' });
    state.ready = true;
    expect(renderHook(() => useResourceStatus(5)).result.current).toMatchObject({
      kind: 'available',
      hasOwnSession: false,
    });
  });

  it('is unknown until readiness and maintenance answered, so a blocked machine never flashes Available', () => {
    state.ready = false;
    state.readinessPending = true;
    const { result, rerender } = renderHook(() => useResourceStatus(5));
    expect(result.current).toBeUndefined();

    state.readinessPending = false;
    state.maintenancePending = true;
    state.maintenances = [maintenance];
    rerender();
    expect(result.current).toBeUndefined();

    state.maintenancePending = false;
    rerender();
    expect(result.current).toMatchObject({ kind: 'maintenance' });
  });

  it('keeps the known status while the active session loads again, so ending a session changes it once', () => {
    state.active = { usage: null, usages: [session(1)], activeSessionCount: 1 };
    const { result, rerender } = renderHook(({ id }) => useResourceStatus(id), { initialProps: { id: 5 } });
    expect(result.current).toMatchObject({ kind: 'mine' });

    state.active = undefined;
    rerender({ id: 5 });
    expect(result.current).toMatchObject({ kind: 'mine' });

    state.active = { usage: null, usages: [], activeSessionCount: 0 };
    rerender({ id: 5 });
    expect(result.current).toMatchObject({ kind: 'available' });

    // Another resource starts unknown, never with the previous one's status.
    state.active = undefined;
    rerender({ id: 6 });
    expect(result.current).toBeUndefined();
  });

  it('waits for the license, then does not wait for a maintenance query it never runs', () => {
    state.modules = undefined;
    const { result, rerender } = renderHook(() => useResourceStatus(5));
    expect(result.current).toBeUndefined();

    state.modules = [];
    rerender();
    expect(result.current).toMatchObject({ kind: 'available' });
  });

  it.each([
    ['an invalid key', () => (state.valid = false)],
    ['a license that failed to load', () => (state.licenseFailed = true)],
  ])('settles without maintenance for %s', (_name, arrange) => {
    // A maintenance the API would report: it must not be asked for, so the resource stays available.
    state.maintenances = [maintenance];
    arrange();
    const { result } = renderHook(() => useResourceStatus(5));
    expect(result.current).toMatchObject({ kind: 'available' });
  });
});
