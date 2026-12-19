const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "3 days ago", "yesterday": the largest unit that fits, in the given language. Under a minute reads as "now". */
export function formatRelativeTime(date: Date, language: string, now: Date = new Date()): string {
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const [unit, size] = UNITS.find(([, unitSeconds]) => Math.abs(seconds) >= unitSeconds) ?? ['second', 1];
  return unit === 'second' ? formatter.format(0, 'second') : formatter.format(Math.round(seconds / size), unit);
}
