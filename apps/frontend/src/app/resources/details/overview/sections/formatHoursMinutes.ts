/** A duration as h:mm, e.g. 3720000 ms is "1:02". The seconds only matter on a live clock. */
export function formatHoursMinutes(durationMs: number): string {
  const minutes = Math.floor(Math.max(durationMs, 0) / 60_000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
