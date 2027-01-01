import React, { useCallback, useMemo } from 'react';
import { Toaster, toast } from 'sonner';
import { AlertCircle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { getLicenseRefusal, getTranslationKeyForApiError, Props as ApiErrorToastProps } from '../utils/apiError';
import { LicenseRefusalToastTitle } from './licenseRefusal/LicenseRefusalToastTitle';
import { LicenseRefusalToastDescription } from './licenseRefusal/LicenseRefusalToastDescription';
import { formatRetryWait, getRetryAfterSeconds } from '../utils/retryAfterSeconds';
import { useAppTheme } from '@attraccess/ui';
import { useIsOverlayOpen } from './useIsOverlayOpen';
import { useToastPlacementStore } from '../stores/toastPlacement.store';
import './toastProvider.css';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export type ToastId = string | number;

interface ToastOptions {
  /** Showing a toast with the id of an open one replaces it. */
  id?: ToastId;
  title: string;
  description?: string;
  type?: ToastType;
  /** Milliseconds; `Infinity` keeps the toast until it is dismissed. */
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

const toastIcons = {
  success: <CheckCircle2 className="h-5 w-5 text-success" />,
  error: <XCircle className="h-5 w-5 text-danger" />,
  warning: <AlertCircle className="h-5 w-5 text-warning" />,
  info: <Info className="h-5 w-5 text-accent" />,
};

/**
 * Sonner's own offset (`base`) plus the safe-area insets, at the top below the development-license banner (its height
 * holds the top safe area), and at the bottom the mobile tab bar.
 */
const toastOffset = (base: string) => ({
  top: `calc(${base} + max(env(safe-area-inset-top, 0px), var(--development-license-banner-height, 0px)))`,
  bottom: `calc(${base} + var(--mobile-tab-bar-offset, 0px) + env(safe-area-inset-bottom, 0px))`,
  left: `calc(${base} + env(safe-area-inset-left, 0px))`,
  right: `calc(${base} + env(safe-area-inset-right, 0px))`,
});

interface ToastProviderProps {
  children: React.ReactNode;
}

export function ToastProvider({ children }: ToastProviderProps) {
  const { resolvedTheme } = useAppTheme();
  // Bottom-right would cover the buttons of bottom drawers and modals; top-center also clears the × of right ones.
  const isOverlayOpen = useIsOverlayOpen();
  const isBottomTaken = useToastPlacementStore((state) => state.isBottomTaken);
  const isOnTop = isOverlayOpen || isBottomTaken;

  return (
    <>
      {children}
      <Toaster
        // Never change `position` at runtime, see toastProvider.css.
        position="bottom-right"
        className={isOnTop ? 'toaster-top' : undefined}
        swipeDirections={isOnTop ? ['top'] : ['bottom', 'right']}
        // Without a tab bar or insets these are sonner's own offsets (24px, 16px on phones).
        offset={toastOffset('24px')}
        mobileOffset={toastOffset('16px')}
        theme={resolvedTheme}
        closeButton
        toastOptions={{
          style: {
            background: 'var(--overlay)',
            color: 'var(--foreground)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--field-radius)',
          },
          actionButtonStyle: { background: 'var(--accent)', color: 'var(--accent-foreground)' },
        }}
      />
    </>
  );
}

export function useToastMessage() {
  const showToast = useCallback(({ id, title, description, type = 'info', duration = 5000, action }: ToastOptions) => {
    const toastFn =
      type === 'error'
        ? toast.error
        : type === 'success'
          ? toast.success
          : type === 'warning'
            ? toast.warning
            : toast.info;

    return toastFn(title, {
      id,
      description,
      icon: toastIcons[type],
      duration,
      action,
    });
  }, []);

  /** Shows the license message when `error` is a 403 the license causes; false (and nothing shown) otherwise. */
  const showLicenseRefusalToast = useCallback((error: unknown): boolean => {
    const refusal = getLicenseRefusal(error);
    if (!refusal) return false;
    toast.error(<LicenseRefusalToastTitle refusal={refusal} />, {
      // One toast per refusal: a polling screen or a repeated click replaces it instead of stacking copies.
      id: `license-refusal:${refusal.code}:${refusal.modules.join(',')}:${refusal.usageLimits.join(',')}`,
      description: <LicenseRefusalToastDescription refusal={refusal} />,
      icon: toastIcons.error,
      duration: 10000,
    });
    return true;
  }, []);

  const showApiErrorToast = useCallback(
    (props: ApiErrorToastProps & Pick<ToastOptions, 'duration'>) => {
      // License refusals read the same on every screen, before any screen's own translation of the error.
      if (showLicenseRefusalToast(props.error)) return;
      const { key, errorMessage } = getTranslationKeyForApiError(props);

      showToast({
        type: 'error',
        duration: props.duration,
        title: props.t(key + '.title'),
        description: props.t(key + '.description', {
          error: errorMessage,
          wait: formatRetryWait(getRetryAfterSeconds(props.error)),
        }),
      });
    },
    [showToast, showLicenseRefusalToast],
  );

  const dismiss = useCallback((id: ToastId) => {
    toast.dismiss(id);
  }, []);

  return useMemo(
    () => ({
      showToast,
      dismiss,
      success: (options: Omit<ToastOptions, 'type'>) => showToast({ ...options, type: 'success' }),
      error: (options: Omit<ToastOptions, 'type'>) => showToast({ ...options, type: 'error' }),
      warning: (options: Omit<ToastOptions, 'type'>) => showToast({ ...options, type: 'warning' }),
      info: (options: Omit<ToastOptions, 'type'>) => showToast({ ...options, type: 'info' }),
      apiError: showApiErrorToast,
      licenseRefusal: showLicenseRefusalToast,
    }),
    [showToast, dismiss, showApiErrorToast, showLicenseRefusalToast],
  );
}
