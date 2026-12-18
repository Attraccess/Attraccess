import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSsoProviders } from './useSsoProviders';

const state = vi.hoisted(() => ({
  license: undefined as { valid: boolean; modules: string[] } | undefined,
  isPending: false,
  providers: [{ id: 1 }],
  enabled: [] as (boolean | undefined)[],
}));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: state.license, isPending: state.isPending && !state.license }),
  useGetAllSsoProviders: (_params: unknown, _client: unknown, options: { enabled?: boolean }) => {
    state.enabled.push(options.enabled);
    return { data: options.enabled ? state.providers : undefined };
  },
}));

const lastEnabled = () => state.enabled[state.enabled.length - 1];

describe('useSsoProviders', () => {
  beforeEach(() => {
    state.license = { valid: true, modules: ['sso'] };
    state.isPending = false;
    state.enabled = [];
  });

  it('loads the providers with a valid license that includes sso', () => {
    const { result } = renderHook(() => useSsoProviders());
    expect(lastEnabled()).toBe(true);
    expect(result.current).toEqual(state.providers);
  });

  it.each([
    ['an invalid key that lists sso', { valid: false, modules: ['sso'] }],
    ['a valid key without sso', { valid: true, modules: ['billing'] }],
    ['a failed license load', undefined],
  ])('does not load the providers for %s', (_name, license) => {
    state.license = license;
    const { result } = renderHook(() => useSsoProviders());
    expect(lastEnabled()).toBe(false);
    expect(result.current).toBeUndefined();
  });

  it('does not load the providers while the license loads', () => {
    state.license = undefined;
    state.isPending = true;
    renderHook(() => useSsoProviders());
    expect(lastEnabled()).toBe(false);
  });
});
