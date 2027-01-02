import { useEffect, useRef } from 'react';

/**
 * Moves the focus to the first `StepHeading` inside the returned container whenever `view` changes, so a screen reader
 * says what is shown now and the focus does not stay on a button that is gone. The first view (after `null`, which
 * means still loading) is left alone. Used by the ZigbeeSection and its LinkedView.
 */
export function useFocusOnChange<T extends HTMLElement>(view: string | null) {
  const container = useRef<T>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (view === null || shown.current === view) return;
    const isFirst = shown.current === null;
    shown.current = view;
    if (!isFirst) container.current?.querySelector<HTMLElement>('h3')?.focus();
  }, [view]);
  return container;
}
