import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Keeps keyboard focus on the card when the control that had it disappears with a status change: the card itself
 * (tabIndex -1) takes it instead of the page body. Only when focus was really lost: if it moved on (an input elsewhere,
 * an open dialog, a click on empty space), the card leaves it alone. Takes the element (from a callback ref), so it also
 * works when the card mounts after the first render.
 */
export function useKeepFocusInCard(element: HTMLElement | null, trigger: unknown) {
  const hadFocus = useRef(false);
  const lastTrigger = useRef(trigger);

  useEffect(() => {
    hadFocus.current = !!element && element.contains(document.activeElement);
    if (!element) return;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const onFocusIn = () => {
      clearTimeout(pending);
      hadFocus.current = true;
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && element.contains(next)) return;
      if (next instanceof Node) {
        hadFocus.current = false;
        return;
      }
      // Without a next target focus either went nowhere (a click on empty space) or its element was removed by the
      // swap (some browsers fire focusout then). Only the first one is a choice of the user: the element is still there.
      const left = event.target;
      pending = setTimeout(() => {
        if (left instanceof Node && left.isConnected) hadFocus.current = false;
      });
    };
    element.addEventListener('focusin', onFocusIn);
    element.addEventListener('focusout', onFocusOut);
    return () => {
      clearTimeout(pending);
      element.removeEventListener('focusin', onFocusIn);
      element.removeEventListener('focusout', onFocusOut);
    };
  }, [element]);

  useLayoutEffect(() => {
    if (lastTrigger.current === trigger) return;
    lastTrigger.current = trigger;
    const active = document.activeElement;
    const isLost = !active || active === document.body;
    if (hadFocus.current && element && isLost) element.focus({ preventScroll: true });
  }, [element, trigger]);
}
