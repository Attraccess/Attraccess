import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useResourceStatus } from './useResourceStatus';

const state = vi.hoisted(() => ({
  active: undefined as unknown,
  maintenances: [] as unknown[],
  ready: true,
  modules: ['maintenance'],
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetOneResourceById: () => ({ data: { maxParallelSessions: 1 } }),
  useResourceUsageGetActiveSession: () => ({ data: state.active }),
  UseResourceUsageGetActiveSessionKeyFn: () => ['active'],
  useGetLicenseInformation: () => ({ data: { modules: state.modules } }),
  useFindMaintenances: (_options: unknown, _key: unknown, query: { enabled: boolean }) => ({
    data: query.enabled ? { data: state.maintenances } : undefined,
  }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../../../../utils/live-updates', () => ({ useLiveUpdates: vi.fn() }));
vi.mock('../../../usage/hooks/useStartReadiness', () => ({
  useStartReadiness: () => ({ ready: state.ready, reasons: [] }),
}));

const session = (userId: number) => ({ id: userId, userId, startTime: '2026-01-01T10:00:00Z' });
const maintenance = { id: 1, startTime: '2026-01-01T09:00:00Z', completedAt: null };

beforeEach(() => {
  state.maintenances = [];
  state.ready = true;
  state.modules = ['maintenance'];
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
});
