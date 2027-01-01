import { useCallback, useEffect, useRef } from 'react';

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
      isPressed.current = button === 0;
    };
    const release = () => {
      isPressed.current = false;
      // The click follows the release, so the layout must stay as it is a moment longer.
      timer = window.setTimeout(() => {
        waiting.current?.();
        waiting.current = null;
      });
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    // Ctrl+click on a Mac: the menu swallows the release.
    window.addEventListener('contextmenu', release, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('contextmenu', release, true);
    };
  }, []);

  return useCallback((action) => {
    if (isPressed.current) waiting.current = action;
    else action();
  }, []);
}
