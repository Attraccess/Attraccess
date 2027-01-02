import { RefObject, useLayoutEffect, useState } from 'react';

/** Below this width the filter buttons no longer fit side by side. */
const NARROW_BELOW_PX = 640;
/** Below this width the buttons only fit when Reset and an unused Saved views are icons. */
const TIGHT_BELOW_PX = 880;

export type BarLayout = 'narrow' | 'tight' | 'wide';

const layoutOf = (width: number): BarLayout => {
  if (width < NARROW_BELOW_PX) return 'narrow';
  return width < TIGHT_BELOW_PX ? 'tight' : 'wide';
};

/** How much room the filter bar has. Measured, as the sidebar takes part of the viewport. */
export function useBarLayout(ref: RefObject<HTMLElement | null>) {
  const [layout, setLayout] = useState<BarLayout>('wide');

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    // An element that is not laid out has no width, and says nothing.
    const measure = () => element.clientWidth > 0 && setLayout(layoutOf(element.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return layout;
}
