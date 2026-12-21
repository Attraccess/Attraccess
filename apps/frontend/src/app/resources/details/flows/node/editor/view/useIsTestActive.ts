import type { FlowTestStateDto } from '@attraccess/react-query-client';
import { useEffect, useState } from 'react';
import { isTestActive, TEST_RESULT_GRACE_MS } from '../../../editSession/testPhase';

/** When an unfinished test stops being active by time alone: its wait for an event runs out, or its run is given up. */
function activeUntil(test: FlowTestStateDto): number {
  return test.claimedAt ? Date.parse(test.claimedAt) + TEST_RESULT_GRACE_MS : Date.parse(test.expiresAt);
}

/**
 * Whether a test still waits or runs. Unlike a clock ticking every second it re-renders only when that changes by time
 * alone (its wait runs out, or its run is given up); any other change comes as a new `test`.
 */
export function useIsTestActive(test: FlowTestStateDto | null): boolean {
  const [now, setNow] = useState(() => Date.now());
  const until = test && !test.finishedAt ? activeUntil(test) : undefined;
  useEffect(() => {
    if (until === undefined) return;
    setNow(Date.now());
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()) + 1);
    return () => clearTimeout(timer);
  }, [until]);
  return test !== null && isTestActive(test, now);
}
