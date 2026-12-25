/**
 * Whole milliseconds on a clock that never steps, for durations and due times inside this process. The wall clock may be
 * set back by NTP or an operator, which would leave a due time in the far future. Never compare the two: expiries and
 * timestamps from or for the server stay on `Date.now()`.
 */
export const monotonicNow = (): number => Math.floor(performance.now());
