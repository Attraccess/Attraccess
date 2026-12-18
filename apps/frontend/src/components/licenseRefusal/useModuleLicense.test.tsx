import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { useModuleLicense, useModuleLicenses } from './useModuleLicense';

const auth = vi.hoisted(() => ({ isAuthenticated: true }));

vi.mock('@attraccess/react-query-client', () => ({ useGetLicenseInformation: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: auth.isAuthenticated }) }));

const answer = (query: object) => vi.mocked(useGetLicenseInformation).mockReturnValue(query as never);
const failed = { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' };

beforeEach(() => {
  vi.clearAllMocks();
  auth.isAuthenticated = true;
});

describe('license requests while signed out', () => {
  const disabled = {
    data: undefined,
    isPending: true,
    failureCount: 0,
    isFetchedAfterMount: false,
    fetchStatus: 'idle',
  };

  it('useModuleLicense disables the license query and stays loading', () => {
    auth.isAuthenticated = false;
    answer(disabled);
    const { result } = renderHook(() => useModuleLicense('billing'));
    expect(vi.mocked(useGetLicenseInformation).mock.calls[0][2]).toMatchObject({ enabled: false });
    expect(result.current.status).toBe('loading');
  });

  it('useModuleLicenses disables the license query and is not settled', () => {
    auth.isAuthenticated = false;
    answer(disabled);
    const { result } = renderHook(() => useModuleLicenses());
    expect(vi.mocked(useGetLicenseInformation).mock.calls[0][2]).toMatchObject({ enabled: false });
    expect(result.current.isSettled).toBe(false);
  });

  it('enables the license query once signed in', () => {
    answer({ data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' });
    renderHook(() => useModuleLicense('billing'));
    expect(vi.mocked(useGetLicenseInformation).mock.calls[0][2]).toMatchObject({ enabled: true });
  });
});

describe('useModuleLicenses', () => {
  it('licenses only listed modules of a valid key', () => {
    answer({ data: { valid: true, modules: ['billing'] } });
    const { result } = renderHook(() => useModuleLicenses());
    expect(result.current.isSettled).toBe(true);
    expect(result.current.isModuleLicensed('billing')).toBe(true);
    expect(result.current.isModuleLicensed('attractap')).toBe(false);
  });

  it('licenses nothing with an invalid key that still lists modules', () => {
    answer({ data: { valid: false, modules: ['billing'] } });
    const { result } = renderHook(() => useModuleLicenses());
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });

  it('is settled but licenses nothing when the license failed to load', () => {
    answer(failed);
    const { result } = renderHook(() => useModuleLicenses());
    expect(result.current.isSettled).toBe(true);
    expect(result.current.isModuleLicensed('billing')).toBe(false);
  });
});
