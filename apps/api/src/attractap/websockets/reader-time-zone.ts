/**
 * Reader clock zone maths. The only place in the reader code that may read the process zone: every reader
 * payload that carries a local time offset goes through `processOffsetMinutes`.
 */

/** Offset (minutes east of UTC) of the API process zone (`TZ`, UTC when unset), at `at`. DST-correct per instant. */
export function processOffsetMinutes(at: Date): number {
  return -at.getTimezoneOffset() || 0;
}
