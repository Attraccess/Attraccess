import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { useModuleLicense } from './useModuleLicense';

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
});

describe('useModuleLicense states', () => {
  it('is licensed only for a valid key that lists the module', () => {
    answer({ data: { valid: true, modules: ['billing'] } });
    expect(renderHook(() => useModuleLicense('billing')).result.current.status).toBe('licensed');
    expect(renderHook(() => useModuleLicense('attractap')).result.current.status).toBe('missing');
  });

  it('is missing with an invalid key that still lists the module', () => {
    answer({ data: { valid: false, modules: ['billing'] } });
    expect(renderHook(() => useModuleLicense('billing')).result.current.status).toBe('missing');
  });

  it('is hidden for billing only, whatever the license says', () => {
    answer({ data: { valid: true, modules: ['billing', 'sso'], billingHidden: true } });
    expect(renderHook(() => useModuleLicense('billing')).result.current).toEqual({ status: 'hidden', refusal: null });
    expect(renderHook(() => useModuleLicense('sso')).result.current.status).toBe('licensed');
  });

  it('is unknown when the license failed to load', () => {
    answer(failed);
    expect(renderHook(() => useModuleLicense('billing')).result.current.status).toBe('unknown');
  });
});
