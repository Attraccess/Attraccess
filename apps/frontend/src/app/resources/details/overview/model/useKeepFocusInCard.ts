import { RefObject, useLayoutEffect, useRef } from 'react';

/**
 * Keeps keyboard focus on the card when the control that had it disappears with a status change: the card itself
 * (tabIndex -1) takes it instead of the page body.
 */
export function useKeepFocusInCard(ref: RefObject<HTMLElement | null>, trigger: unknown) {
  const hadFocus = useRef(false);
  const lastTrigger = useRef(trigger);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onFocusIn = () => {
      hadFocus.current = true;
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node) hadFocus.current = false;
    };
    element.addEventListener('focusin', onFocusIn);
    element.addEventListener('focusout', onFocusOut);
    return () => {
      element.removeEventListener('focusin', onFocusIn);
      element.removeEventListener('focusout', onFocusOut);
    };
  }, [ref]);

  useLayoutEffect(() => {
    if (lastTrigger.current === trigger) return;
    lastTrigger.current = trigger;
    const element = ref.current;
    if (hadFocus.current && element && !element.contains(document.activeElement))
      element.focus({ preventScroll: true });
  }, [ref, trigger]);
}
