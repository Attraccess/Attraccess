/** The expected end of a maintenance that starts at `startTime` and is expected to take `minutes`, as ISO text. */
export function expectedEnd(startTime: Date, minutes?: number | null): string | undefined {
  return minutes ? new Date(startTime.getTime() + minutes * 60_000).toISOString() : undefined;
}
