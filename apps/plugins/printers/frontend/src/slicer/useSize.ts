import { useLayoutEffect, useState, type RefCallback } from 'react';

interface Size {
  width: number;
  height: number;
}

/** The size of an element on the page in CSS pixels, followed as it changes; give it the first of the two as `ref`. */
export function useSize(): [RefCallback<HTMLElement>, Size] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!node) return setSize({ width: 0, height: 0 });
    const measure = () => setSize({ width: node.offsetWidth, height: node.offsetHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, size];
}
