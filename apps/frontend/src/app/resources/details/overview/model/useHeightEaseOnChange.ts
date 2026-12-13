import { useEffect, useLayoutEffect, useRef } from 'react';

const DURATION_MS = 380;
const EASE_OUT_QUART = 'cubic-bezier(0.165, 0.84, 0.44, 1)';

/** A value that only turns up after loading (undefined -> value) is the first render, not a change. */
export const isRealChange = (previous: unknown, next: unknown) =>
  previous !== undefined && next !== undefined && previous !== next;

function easeFrom(element: HTMLElement, from: number) {
  const to = element.offsetHeight;
  if (!from || from === to || typeof element.animate !== 'function') return;
  element.animate(
    [
      { height: `${from}px`, overflow: 'hidden' },
      { height: `${to}px`, overflow: 'hidden' },
    ],
    { duration: DURATION_MS, easing: EASE_OUT_QUART },
  );
}

/**
 * Eases the height of `element` from its old to its new value when `trigger` changes, instead of jumping. The old height
 * comes from a ResizeObserver (it fires after layout, so it still holds the old value while the change commits); the
 * new one is read once per change. Does nothing while `enabled` is false (motion Off), on first render (including a
 * value that only arrives after loading) and where the Web Animations API is missing. Takes the element (from a
 * callback ref), so the observer also starts when the element mounts after the first render.
 */
export function useHeightEaseOnChange(element: HTMLElement | null, trigger: unknown, enabled: boolean) {
  const lastHeight = useRef(0);
  const lastTrigger = useRef(trigger);

  useEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      lastHeight.current = element.offsetHeight;
    });
    observer.observe(element);
    lastHeight.current = element.offsetHeight;
    return () => observer.disconnect();
  }, [element]);

  useLayoutEffect(() => {
    const previous = lastTrigger.current;
    lastTrigger.current = trigger;
    if (!enabled || !element || !isRealChange(previous, trigger)) return;
    easeFrom(element, lastHeight.current);
  }, [element, trigger, enabled]);
}
