import { act, render, renderHook, waitFor } from '@testing-library/react';
import { isValidElement, type ReactElement } from 'react';
import type { ToasterProps } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { ApiError } from '@attraccess/react-query-client';
import { useToastPlacementStore } from '../stores/toastPlacement.store';
import { ToastProvider, useToastMessage } from './toastProvider';
import { LicenseRefusalToastTitle } from './licenseRefusal/LicenseRefusalToastTitle';
import { LicenseRefusalToastDescription } from './licenseRefusal/LicenseRefusalToastDescription';

const sonner = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}));
const toaster = vi.hoisted(() => vi.fn((_props: ToasterProps) => null));
vi.mock('sonner', () => ({ toast: sonner, Toaster: toaster }));
vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'light' }) }));

const apiError = (status: number, body: unknown) =>
  new ApiError(
    { method: 'POST', url: '/api/users' },
    { body, ok: false, status, statusText: '', url: '/api/users' },
    'Forbidden',
  );

const translate = { t: (key: string) => key, tExists: () => true, baseTranslationKey: 'invite.errors' };

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  document.body.innerHTML = '';
});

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

describe('ToastProvider', () => {
  const lastProps = () => toaster.mock.calls[toaster.mock.calls.length - 1][0];

  it('keeps toasts off the buttons of a page that has them at the bottom', () => {
    render(<ToastProvider>content</ToastProvider>);
    act(() => useToastPlacementStore.getState().setIsBottomTaken(true));
    expect(lastProps()).toMatchObject({ className: 'toaster-top', swipeDirections: ['top'] });
    act(() => useToastPlacementStore.getState().setIsBottomTaken(false));
    expect(lastProps()).toMatchObject({ className: undefined });
  });

  it('moves the toaster to the top while a dialog is open, without ever changing its position', async () => {
    render(<ToastProvider>content</ToastProvider>);
    expect(lastProps()).toMatchObject({ className: undefined, swipeDirections: ['bottom', 'right'] });

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    await waitFor(() => expect(lastProps()).toMatchObject({ className: 'toaster-top', swipeDirections: ['top'] }));

    dialog.remove();
    await waitFor(() => expect(lastProps().className).toBeUndefined());
    expect(new Set(toaster.mock.calls.map(([props]) => props.position))).toEqual(new Set(['bottom-right']));
  });

  it('keeps the top offset clear of the safe area and of the development-license banner', () => {
    render(<ToastProvider>content</ToastProvider>);
    const top = (base: string) =>
      `calc(${base} + max(env(safe-area-inset-top, 0px), var(--development-license-banner-height, 0px)))`;
    expect(lastProps().offset).toMatchObject({ top: top('24px') });
    expect(lastProps().mobileOffset).toMatchObject({ top: top('16px') });
  });
});
