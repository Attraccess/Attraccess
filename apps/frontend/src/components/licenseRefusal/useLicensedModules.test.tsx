import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { useLicensedModules } from './useLicensedModules';

const auth = vi.hoisted(() => ({ isAuthenticated: true }));

vi.mock('@attraccess/react-query-client', () => ({ useGetLicenseInformation: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: auth.isAuthenticated }) }));

const answer = (query: object) => vi.mocked(useGetLicenseInformation).mockReturnValue(query as never);
const failed = { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' };

beforeEach(() => {
  vi.clearAllMocks();
  auth.isAuthenticated = true;
});

describe('useLicensedModules', () => {
  it('disables the license query while signed out and is not settled', () => {
    auth.isAuthenticated = false;
    answer({ data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'idle' });
    const { result } = renderHook(() => useLicensedModules());
    expect(vi.mocked(useGetLicenseInformation).mock.calls[0][2]).toMatchObject({ enabled: false });
    expect(result.current.isSettled).toBe(false);
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });

  it('is not settled and licenses nothing while the license loads', () => {
    answer({ data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' });
    const { result } = renderHook(() => useLicensedModules());
    expect(vi.mocked(useGetLicenseInformation).mock.calls[0][2]).toMatchObject({ enabled: true });
    expect(result.current.isSettled).toBe(false);
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });

  it('licenses only listed modules of a valid key', () => {
    answer({ data: { valid: true, modules: ['billing'] } });
    const { result } = renderHook(() => useLicensedModules());
    expect(result.current.isSettled).toBe(true);
    expect(result.current.isModuleLicensed('billing')).toBe(true);
    expect(result.current.isModuleLicensed('attractap')).toBe(false);
  });

  it('licenses nothing with an invalid key that still lists modules', () => {
    answer({ data: { valid: false, modules: ['billing'] } });
    const { result } = renderHook(() => useLicensedModules());
    expect(result.current.isSettled).toBe(true);
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });

  it('is settled but licenses nothing when the license failed to load', () => {
    answer(failed);
    const { result } = renderHook(() => useLicensedModules());
    expect(result.current.isSettled).toBe(true);
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });

  it.each([
    ['a module the license refuses', { data: { valid: true, modules: [], disabledModules: ['billing'] } }, true],
    ['every module of an invalid key', { data: { valid: false, modules: ['billing'] } }, true],
    ['no licensed module', { data: { valid: true, modules: ['billing'] } }, false],
    [
      'nothing while the license loads',
      { data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' },
      false,
    ],
    ['nothing when the license failed to load', failed, false],
  ])('calls %s missing', (_case, query, isMissing) => {
    answer(query);
    const { result } = renderHook(() => useLicensedModules());
    expect(result.current.isModuleMissing('billing')).toBe(isMissing);
  });
});
