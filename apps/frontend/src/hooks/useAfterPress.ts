import { useCallback, useEffect, useRef } from 'react';

/** How long a tap may take from lifting the finger to its click. Not every tap ends in one. */
const TAP_CLICK_TIMEOUT_MS = 400;

/**
 * Runs something at once, or after the mouse press or tap in progress. For a message that appears when a field loses
 * the focus: shown while the button that took the focus is still held down, it would push the button away from the
 * pointer, and the click would be lost.
 */
export function useAfterPress(): (action: () => void) => void {
  const isPressed = useRef(false);
  const waiting = useRef<(() => void) | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const press = ({ button }: PointerEvent) => {
      window.clearTimeout(timer);
      isPressed.current = button === 0;
    };
    const end = () => {
      window.clearTimeout(timer);
      isPressed.current = false;
      // The click follows the release, so the layout must stay as it is a moment longer.
      timer = window.setTimeout(() => {
        waiting.current?.();
        waiting.current = null;
      });
    };
    const release = ({ pointerType }: PointerEvent) => {
      if (pointerType === 'mouse') {
        end();
        return;
      }
      // A tap moves the focus only after the finger or pen is lifted, just before its click.
      window.clearTimeout(timer);
      timer = window.setTimeout(end, TAP_CLICK_TIMEOUT_MS);
    };
    const click = () => {
      if (isPressed.current) end();
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('click', click, true);
    window.addEventListener('pointercancel', end, true);
    // Ctrl+click on a Mac: the menu swallows the release.
    window.addEventListener('contextmenu', end, true);
    // Safari sends neither a release nor a cancel once something is dragged.
    window.addEventListener('dragstart', end, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('contextmenu', end, true);
      window.removeEventListener('dragstart', end, true);
    };
  }, []);

  return useCallback((action) => {
    if (isPressed.current) waiting.current = action;
    else action();
  }, []);
}
