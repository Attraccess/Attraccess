import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind's `sm` breakpoint: narrower than this is a phone. */
const PHONE_QUERY = '(max-width: 639.98px)';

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
