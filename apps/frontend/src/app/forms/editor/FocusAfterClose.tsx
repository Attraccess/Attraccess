import { useLayoutEffect, useRef } from 'react';

interface FocusAfterCloseProps {
  /** The element to focus, looked up when the dialog has closed. */
  target: () => HTMLElement | null | undefined;
}

/**
 * Rendered inside a dialog: when the dialog has closed (this unmounts with it) and focus fell to the page because the
 * element that opened it is gone, focuses `target`. The dialog's own focus return runs first and wins when it can.
 */
export function FocusAfterClose({ target }: Readonly<FocusAfterCloseProps>) {
  const latest = useRef(target);
  latest.current = target;
  useLayoutEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        latest.current()?.focus();
      });
    },
    [],
  );
  return null;
}
