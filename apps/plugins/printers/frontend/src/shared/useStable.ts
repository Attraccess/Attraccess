import { useCallback, useRef } from 'react';

/** A function that stays the same while it always calls the newest `run`. For handlers, not while rendering. */
export function useStable<Args extends unknown[], Result>(run: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(run);
  latest.current = run;
  return useCallback((...args: Args) => latest.current(...args), []);
}
