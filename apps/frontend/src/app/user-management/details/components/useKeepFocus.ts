import { useEffect, useRef } from 'react';

/** Long enough for a closing dialog to let go of the focus. */
const DIALOG_CLOSE_MS = 500;

/**
 * For actions that remove their own button (enable, unlock, approve): focus then goes to the open drawer, else to the
 * page heading, instead of being lost to the page body. `state` is what the action changes, undefined while loading.
 * Shared by UserAccessSection, DisabledNotice, AccountLockoutNotice and TwoFactorRecoverySection.
 */
export function useKeepFocus(state: string | boolean | undefined) {
  const previous = useRef(state);

  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (before === undefined || before === state) return;

    const timer = window.setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const target = document.querySelector('[role="dialog"]') ?? document.querySelector('h1[tabindex]');
      (target as HTMLElement | null)?.focus();
    }, DIALOG_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [state]);
}
