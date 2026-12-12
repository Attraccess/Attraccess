import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

const DURATION_MS = 380;
const EASE_OUT_QUART = 'cubic-bezier(0.165, 0.84, 0.44, 1)';

/**
 * Eases the height of `ref` from its old to its new value when `trigger` changes, instead of jumping. The old height
 * comes from a ResizeObserver (it fires after layout, so it still holds the old value while the change commits); the
 * new one is read once per change. Does nothing while `enabled` is false (motion Off), on first render and where the
 * Web Animations API is missing.
 */
export function useHeightEaseOnChange(ref: RefObject<HTMLElement | null>, trigger: unknown, enabled: boolean) {
  const lastHeight = useRef(0);
  const lastTrigger = useRef(trigger);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      lastHeight.current = element.offsetHeight;
    });
    observer.observe(element);
    lastHeight.current = element.offsetHeight;
    return () => observer.disconnect();
  }, [ref]);

  useLayoutEffect(() => {
    if (lastTrigger.current === trigger) return;
    lastTrigger.current = trigger;
    const element = ref.current;
    if (!enabled || !element || typeof element.animate !== 'function') return;
    const from = lastHeight.current;
    const to = element.offsetHeight;
    if (!from || from === to) return;
    element.animate(
      [
        { height: `${from}px`, overflow: 'hidden' },
        { height: `${to}px`, overflow: 'hidden' },
      ],
      { duration: DURATION_MS, easing: EASE_OUT_QUART },
    );
  }, [ref, trigger, enabled]);
}
