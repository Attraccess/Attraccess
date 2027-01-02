import { useEffect, useRef } from 'react';

/**
 * Keeps the keyboard in place when what had the focus inside the returned container disappears, such as a button that
 * was pressed: the focus goes to the element marked `data-focus-fallback` (a heading with `tabIndex={-1}`). Somebody
 * who is elsewhere, for example typing a name, is left alone.
 */
export function useKeptFocus<T extends HTMLElement>() {
  const container = useRef<T>(null);
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const remember = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && container.current?.contains(target)) focused.current = target;
    };
    document.addEventListener('focusin', remember);
    return () => document.removeEventListener('focusin', remember);
  }, []);
  // After every render: only then is it known what is gone.
  useEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    container.current?.querySelector<HTMLElement>('[data-focus-fallback]')?.focus({ preventScroll: true });
  });
  return container;
}
