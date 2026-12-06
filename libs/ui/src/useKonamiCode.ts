import { useEffect, useLayoutEffect, useRef } from 'react';
import { isKonamiCode, pushKonamiKey, touchToKonamiKey } from './konamiCode';

/** Keys pressed on their own while typing B and A in capitals; they are not part of the code. */
const modifierKeys = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

/**
 * Calls `onEntered` each time the Konami code is entered anywhere on the page: typed on a keyboard, or on a touch
 * screen swiped (up, up, down, down, left, right, left, right) and then tapped twice.
 */
export function useKonamiCode(onEntered: () => void) {
  const onEnteredRef = useRef(onEntered);
  useLayoutEffect(() => {
    onEnteredRef.current = onEntered;
  });

  useEffect(() => {
    let recent: string[] = [];
    let touchStart: { x: number; y: number; time: number } | null = null;

    const record = (key: string) => {
      recent = pushKonamiKey(recent, key);
      if (isKonamiCode(recent)) {
        recent = [];
        onEnteredRef.current();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || typeof event.key !== 'string' || modifierKeys.has(event.key)) return;
      record(event.key);
    };
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      touchStart = touch ? { x: touch.clientX, y: touch.clientY, time: event.timeStamp } : null;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touchStart || !touch || event.touches.length > 0) return;
      const key = touchToKonamiKey(
        touch.clientX - touchStart.x,
        touch.clientY - touchStart.y,
        event.timeStamp - touchStart.time,
        recent,
      );
      touchStart = null;
      if (key) record(key);
      else recent = [];
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);
}
