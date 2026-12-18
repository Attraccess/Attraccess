import { useCallback, useSyncExternalStore } from 'react';

/**
 * The host's phone breakpoint (the resource page's `PHONE_QUERY`): below it the page shows this section in its
 * bottom sheet, so the week drawer opens from the bottom too.
 */
export const PHONE_QUERY = '(max-width: 47.999rem)';

const canMatch = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';

/** Whether the viewport is a phone's width. Without `matchMedia` (tests) it is not. */
export function useIsPhone(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    if (!canMatch()) return () => undefined;
    const query = window.matchMedia(PHONE_QUERY);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return useSyncExternalStore(subscribe, () => (canMatch() ? window.matchMedia(PHONE_QUERY).matches : false));
}
