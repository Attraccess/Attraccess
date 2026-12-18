import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSidebarItems, SIDEBAR_ITEMS, type SidebarItem } from './navigation';

const state = vi.hoisted(() => ({
  license: undefined as unknown,
  /** Without a license: whether the request failed (after its retries) or is still running. */
  failed: true,
  isAuthenticated: true,
  licenseQuery: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetLicenseInformation: (_p: unknown, _q: unknown, options: { enabled: boolean }) => {
    state.licenseQuery(options);
    if (state.license) return { data: state.license, isPending: false, fetchStatus: 'idle' };
    if (!options.enabled) return { data: undefined, isPending: true, failureCount: 0, fetchStatus: 'idle' };
    return state.failed
      ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
      : { data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' };
  },
  useMessagingGetUnreadCount: () => ({ data: undefined }),
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: state.isAuthenticated, user: { id: 1 } }),
}));

const leaves = SIDEBAR_ITEMS.flatMap((item) => (item.isGroup ? item.items : [item as SidebarItem]));
const paths = () =>
  renderHook(() => useSidebarItems())
    .result.current.flatMap((item) => (item.isGroup ? item.items : [item as SidebarItem]))
    .map((item) => item.path);
const ungated = leaves.filter((item) => !item.licenseModule).map((item) => item.path);
const gated = leaves.filter((item) => item.licenseModule).map((item) => item.path);

beforeEach(() => {
  state.license = undefined;
  state.failed = true;
  state.isAuthenticated = true;
});

describe('useSidebarItems licensing', () => {
  it('has gated entries to test', () => {
    expect(gated.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps every ungated entry and hides gated ones when the license failed to load', () => {
    const shown = paths();
    ungated.forEach((path) => expect(shown).toContain(path));
    gated.forEach((path) => expect(shown).not.toContain(path));
  });

  it('keeps every ungated entry and hides gated ones while the license loads', () => {
    state.failed = false;
    const shown = paths();
    ungated.forEach((path) => expect(shown).toContain(path));
    gated.forEach((path) => expect(shown).not.toContain(path));
  });

  it('hides every module of an invalid key', () => {
    state.license = { valid: false, modules: ['billing', 'attractap', 'balena'] };
    const shown = paths();
    ungated.forEach((path) => expect(shown).toContain(path));
    gated.forEach((path) => expect(shown).not.toContain(path));
  });

  it('shows only the licensed module of a valid key', () => {
    state.license = { valid: true, modules: ['billing'] };
    const shown = paths();
    const billing = leaves.filter((item) => item.licenseModule === 'billing');
    expect(billing.length).toBeGreaterThan(0);
    billing.forEach((item) => expect(shown).toContain(item.path));
    gated
      .filter((path) => !billing.some((item) => item.path === path))
      .forEach((path) => expect(shown).not.toContain(path));
  });

  it('requests no license while signed out', () => {
    state.isAuthenticated = false;
    const shown = paths();
    expect(state.licenseQuery).toHaveBeenLastCalledWith({ enabled: false });
    ungated.forEach((path) => expect(shown).toContain(path));
    gated.forEach((path) => expect(shown).not.toContain(path));
  });
});
