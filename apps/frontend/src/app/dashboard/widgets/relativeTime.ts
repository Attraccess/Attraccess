const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/**
 * "3 days ago", "yesterday": the largest unit that fits, counted in whole units (23 h 40 min is "23 hours ago", not
 * "24"), in the given language. Under a minute gives `null`, for the caller's own "just now"; so does a time slightly
 * ahead (a clock a little off): "last used in 10 minutes" would make no sense.
 */
export function formatRelativeTime(date: Date, language: string, now: Date = new Date()): string | null {
  const seconds = Math.max(0, (now.getTime() - date.getTime()) / 1000);
  const match = UNITS.find(([, unitSeconds]) => seconds >= unitSeconds);
  if (!match) return null;
  const [unit, size] = match;
  return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
}
