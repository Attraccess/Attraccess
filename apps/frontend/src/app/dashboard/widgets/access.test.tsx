import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanOpenPage } from './access';

const state = vi.hoisted(() => ({
  license: { valid: true, modules: [] as string[] } as { valid: boolean; modules: string[] } | undefined,
  denied: new Set<string>(),
  failed: false,
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetLicenseInformation: () =>
    state.license
      ? { data: state.license }
      : state.failed
        ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
        : { data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' },
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock('../../layout/sidebar/useShowNavItem', () => ({
  useShowNavItem: () => (item: { path: string }) => !state.denied.has(item.path),
}));

const canOpen = (path: string) => renderHook(() => useCanOpenPage()).result.current(path);

beforeEach(() => {
  state.license = { valid: true, modules: [] };
  state.denied = new Set();
  state.failed = false;
});

describe('useCanOpenPage', () => {
  it.each([
    ['/billing', 'billing'],
    ['/attractap/readers', 'attractap'],
  ])('needs the license module of %s', (path, module) => {
    expect(canOpen(path)).toBe(false);
    state.license = { valid: true, modules: [module] };
    expect(canOpen(path)).toBe(true);
  });

  it('needs the route permission the sidebar checks', () => {
    state.denied.add('/users');
    expect(canOpen('/users')).toBe(false);
    expect(canOpen('/messages')).toBe(true);
  });

  it('refuses licensed pages until the license has loaded', () => {
    state.license = undefined;
    expect(canOpen('/billing')).toBe(false);
    expect(canOpen('/resources')).toBe(true);
  });

  it('refuses licensed pages when the license failed to load', () => {
    state.license = undefined;
    state.failed = true;
    expect(canOpen('/billing')).toBe(false);
    expect(canOpen('/resources')).toBe(true);
  });

  it('refuses licensed pages for an invalid key that lists the module', () => {
    state.license = { valid: false, modules: ['billing'] };
    expect(canOpen('/billing')).toBe(false);
  });
});
