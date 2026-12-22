// Keeps a table's message inside the visible part of a table that is wider than the screen
// FEATURE: every table explains why it shows no rows
import { type ReactNode, useEffect, useState } from 'react';

/**
 * Holds its children at the left edge of the table's scroll area and no wider than what is visible of it. The width is
 * measured: CSS containment would collapse a table that sizes itself by its content, e.g. in an `items-start` row.
 */
export function DataTableVisibleArea({ children }: Readonly<{ children: ReactNode }>) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [visibleWidth, setVisibleWidth] = useState<number>();

  useEffect(() => {
    const scroller = element?.closest('[data-slot="table-scroll-container"]');
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setVisibleWidth(scroller.clientWidth || undefined));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [element]);

  return (
    <div ref={setElement} className="sticky left-0" style={{ maxWidth: visibleWidth }}>
      {children}
    </div>
  );
}
