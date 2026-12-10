import { useEffect, useState } from 'react';

// setTimeout takes at most a signed 32-bit delay.
const MAX_TIMEOUT_MS = 2_147_483_647;

/** The current time, re-read exactly when one of the given instants passes. */
export function useNowAtBoundaries(instants: number[]): number {
  const [now, setNow] = useState(() => Date.now());
  const nextChange = Math.min(...instants.filter((time) => time > now));
  useEffect(() => {
    if (!Number.isFinite(nextChange)) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(nextChange - Date.now() + 50, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [nextChange]);
  return now;
}
