import { useEffect, useRef, useState } from 'react';

/**
 * Counts changes of `value` while the component stays mounted: 0 until the first change, never on first render and
 * never for a value that only turns up after loading (`undefined` → value). Components turn the count into
 * `data-pulse="a|b"` (see pulseAttribute), which restarts one CSS animation per change without remounting.
 */
export function useChangePulse<T>(value: T | undefined): number {
  const previous = useRef(value);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (before !== undefined && value !== undefined && before !== value) setCount((current) => current + 1);
  }, [value]);
  return count;
}

/** The `data-pulse` value for a change count: alternating names restart the animation. */
export function pulseAttribute(count: number): 'a' | 'b' | undefined {
  if (count === 0) return undefined;
  return count % 2 === 1 ? 'a' : 'b';
}
