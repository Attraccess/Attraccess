/**
 * The instance's single time zone: the API process zone (`TZ`), UTC when it is unset or not a zone name.
 * `resolved` is the zone the runtime reports; only tests pass another one.
 */
export function serverTimeZone(
  resolved: string | undefined = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  if (!resolved) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: resolved });
    return resolved;
  } catch {
    return 'UTC';
  }
}
