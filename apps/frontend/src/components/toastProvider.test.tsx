import { renderHook } from '@testing-library/react';
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { ApiError } from '@attraccess/react-query-client';
import { useToastMessage } from './toastProvider';
import { LicenseRefusalToastTitle } from './licenseRefusal/LicenseRefusalToastTitle';
import { LicenseRefusalToastDescription } from './licenseRefusal/LicenseRefusalToastDescription';

const sonner = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: sonner, Toaster: () => null }));
vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'light' }) }));

const apiError = (status: number, body: unknown) =>
  new ApiError(
    { method: 'POST', url: '/api/users' },
    { body, ok: false, status, statusText: '', url: '/api/users' },
    'Forbidden',
  );

const translate = { t: (key: string) => key, tExists: () => true, baseTranslationKey: 'invite.errors' };

beforeEach(() => vi.clearAllMocks());

describe('useToastMessage().apiError', () => {
  it('shows the shared license message for a license 403, before the screen translation', () => {
    const { result } = renderHook(() => useToastMessage());
    const body = {
      code: LicenseRefusalCode.UsageLimitReached,
      message: 'LICENSE_USAGE_LIMIT_REACHED',
      usageLimits: ['users'],
    };
    result.current.apiError({ ...translate, error: apiError(403, body) });

    expect(sonner.error).toHaveBeenCalledTimes(1);
    const [title, options] = sonner.error.mock.calls[0] as [ReactElement, { description: ReactElement }];
    const refusal = { code: LicenseRefusalCode.UsageLimitReached, modules: [], usageLimits: ['users'] };
    expect(isValidElement(title) && title.type).toBe(LicenseRefusalToastTitle);
    expect(title.props).toEqual({ refusal });
    expect(options.description.type).toBe(LicenseRefusalToastDescription);
    expect(options.description.props).toEqual({ refusal });
  });

  it('keeps the screen translation for a 403 without a license code', () => {
    const { result } = renderHook(() => useToastMessage());
    result.current.apiError({ ...translate, error: apiError(403, { message: 'Forbidden resource' }) });
    expect(sonner.error).toHaveBeenCalledWith(
      'invite.errors.Forbidden resource.title',
      expect.objectContaining({ description: expect.any(String) }),
    );
  });

  it('reports whether licenseRefusal showed a message', () => {
    const { result } = renderHook(() => useToastMessage());
    expect(result.current.licenseRefusal(apiError(403, { message: 'Forbidden resource' }))).toBe(false);
    expect(sonner.error).not.toHaveBeenCalled();
    expect(result.current.licenseRefusal(apiError(403, { code: LicenseRefusalCode.NotValid }))).toBe(true);
    expect(sonner.error).toHaveBeenCalledTimes(1);
  });

  it('gives the same refusal the same toast id, so repeats replace the open toast', () => {
    const { result } = renderHook(() => useToastMessage());
    const noKey = () => apiError(403, { code: LicenseRefusalCode.KeyNotConfigured });
    result.current.licenseRefusal(noKey());
    result.current.licenseRefusal(noKey());
    result.current.licenseRefusal(apiError(403, { code: LicenseRefusalCode.NotValid }));
    const ids = sonner.error.mock.calls.map(([, options]) => (options as { id?: string }).id);
    expect(ids[0]).toBeDefined();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});
