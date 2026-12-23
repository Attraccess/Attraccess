// Keeps a table's message inside the visible part of a table that is wider than the screen
// FEATURE: every table explains why it shows no rows
import { type ReactNode, useEffect, useRef } from 'react';

/**
 * Holds its children at the left edge of the table's scroll area and no wider than what is visible of it. The width is
 * measured: CSS containment would collapse a table that sizes itself by its content, e.g. in an `items-start` row.
 */
export function DataTableVisibleArea({ children }: Readonly<{ children: ReactNode }>) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    const scroller = element?.closest('[data-slot="table-scroll-container"]');
    if (!element || !scroller || typeof ResizeObserver === 'undefined') return;
    // Uncapped while measuring: a table sized by its content is only as wide as this message and would never grow back.
    const fit = () => {
      element.style.maxWidth = '';
      // One pixel more, as `clientWidth` is rounded: half a pixel less than the text needs would break its line.
      if (scroller.clientWidth) element.style.maxWidth = `${scroller.clientWidth + 1}px`;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    // Such a table does not resize with the window while its message is capped, so the observer alone misses it.
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  return (
    <div ref={ref} className="sticky left-0">
      {children}
    </div>
  );
}
