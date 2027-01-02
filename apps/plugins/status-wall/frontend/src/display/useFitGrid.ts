import { useEffect, useState } from 'react';
import { fitGrid, type GridFit } from './fitGrid';

/** Measures the element behind `ref` and fits `count` tiles into it (see {@link fitGrid}). */
export function useFitGrid(count: number, gap: number) {
  // State, not a ref object: the page replaces the element after it showed a link that did not work.
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  const fit: GridFit = fitGrid(count, size.width, size.height, gap);
  return { ref: setElement, ...fit };
}
