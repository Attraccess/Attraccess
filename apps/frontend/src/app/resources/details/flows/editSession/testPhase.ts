import type { FlowTestStateDto } from '@attraccess/react-query-client';

/**
 * A claimed test whose run has not finished this long after it started is taken as ended (e.g. the API instance
 * stopped). Generous, since a run may hold Wait steps.
 */
export const TEST_RESULT_GRACE_MS = 60 * 60_000;

/**
 * - `waiting`: listens for a trigger event.
 * - `running`: an event started the run; it has not finished yet.
 * - `expired`: no event came while it listened.
 * - `noResult`: its run never reported an end (e.g. the API instance stopped); taken as ended.
 * - `finished`: its run ended, passed or failed.
 */
export type TestPhase = 'waiting' | 'running' | 'expired' | 'noResult' | 'finished';

export function testPhase(test: FlowTestStateDto, now: number): TestPhase {
  if (test.finishedAt) return 'finished';
  const expiresAt = Date.parse(test.expiresAt);
  if (!test.claimedAt) return now < expiresAt ? 'waiting' : 'expired';
  return now > Date.parse(test.claimedAt) + TEST_RESULT_GRACE_MS ? 'noResult' : 'running';
}

/** Whether the test still waits or runs, so its state can still change. */
export const isTestActive = (test: FlowTestStateDto, now: number): boolean => {
  const phase = testPhase(test, now);
  return phase === 'waiting' || phase === 'running';
};
