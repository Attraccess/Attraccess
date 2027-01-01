import { useEffect, useRef } from 'react';

/** Long enough for a closing dialog to let go of the focus. */
const DIALOG_CLOSE_MS = 500;

/**
 * Once dialogs are closed: when the focus fell to the page body, moves it to the open drawer, else to the first link or
 * button of `row`, else (a filter can hide the row) of the first row left in `list`, else to the page heading. Returns
 * the timer.
 */
export function focusAfterRemoval(row?: HTMLElement | null, list?: HTMLElement | null): number {
  return window.setTimeout(() => {
    if (document.activeElement !== document.body) return;
    const target =
      document.querySelector('[role="dialog"]') ??
      (row?.isConnected ? row.querySelector('a, button') : null) ??
      (list?.isConnected ? list.querySelector('[data-access-row] :is(a, button)') : null) ??
      document.querySelector('h1[tabindex]');
    (target as HTMLElement | null)?.focus();
  }, DIALOG_CLOSE_MS);
}

/**
 * For actions that remove their own button (enable, unlock, approve): focus then goes to the open drawer, else to the
 * page heading, instead of being lost to the page body. `state` is what the action changes, undefined while loading.
 * Shared by UserDetails (SSO link), UserAccessSection, DisabledNotice, AccountLockoutNotice, TwoFactorRecoverySection and
 * ResourceAccessSection.
 */
export function useKeepFocus(state: string | boolean | undefined) {
  const previous = useRef(state);

  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (before === undefined || before === state) return;

    const timer = focusAfterRemoval();
    return () => window.clearTimeout(timer);
  }, [state]);
}
