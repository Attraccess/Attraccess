import { useLayoutEffect, useRef } from 'react';

interface FocusAfterCloseProps {
  /** The element to focus, looked up when this has unmounted. */
  target: () => HTMLElement | null | undefined;
}

/**
 * Rendered inside a dialog: when the dialog has closed (this unmounts with it) and focus fell to the page because the
 * element that opened it is gone, focuses `target`. The dialog's own focus return runs first and wins when it can.
 * On a page, give it a `key` that changes when a pressed control disappears with the change it makes.
 */
export function FocusAfterClose({ target }: Readonly<FocusAfterCloseProps>) {
  const latest = useRef(target);
  latest.current = target;
  const isMounted = useRef(false);
  useLayoutEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      requestAnimationFrame(() => {
        // Strict mode runs this clean-up once on mount, when nothing has closed.
        if (isMounted.current || (document.activeElement && document.activeElement !== document.body)) return;
        latest.current()?.focus();
      });
    };
  }, []);
  return null;
}
