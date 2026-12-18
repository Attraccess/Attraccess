let cached: { tz: string | undefined; zone: string } | undefined;

/**
 * The instance's single time zone: the zone of the API process, set by `TZ`. When `TZ` is unset, Node uses the
 * system zone (UTC in the Docker image). UTC when the runtime reports no zone name, for example for an invalid
 * `TZ` or an offset such as `GMT+5`.
 *
 * The reservations plugin cannot import host code and keeps its own copy (`apps/plugins/reservations/backend/time/
 * zone.ts`); keep both rules the same.
 */
export function serverTimeZone(): string {
  // `TZ` can change at runtime (tests do); the zone is resolved again when it does.
  const tz = process.env['TZ'];
  if (cached === undefined || cached.tz !== tz) {
    cached = { tz, zone: timeZoneOrUtc(Intl.DateTimeFormat().resolvedOptions().timeZone) };
  }
  return cached.zone;
}

/** `resolved` when it names a zone, otherwise UTC. Node reports offsets such as `+05:00` for some `TZ` values. */
export function timeZoneOrUtc(resolved: string | null | undefined): string {
  if (!resolved || /^[+-]/.test(resolved)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: resolved });
    return resolved;
  } catch {
    return 'UTC';
  }
}
