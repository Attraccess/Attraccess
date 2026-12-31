/** The calendar month, YYYY-MM, of a time zone. One formatter per call site, since creating one is expensive. */
export function createMonthReader(timeZone: string): (date: Date) => string {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' });
  return (date) => {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}`;
  };
}

/** The calendar year of a time zone. */
export function localYear(date: Date, timeZone: string): string {
  return createMonthReader(timeZone)(date).slice(0, 4);
}

/** The nearest multiple of `step`. */
export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Share of the others (0 to 100) whose value is below the own one. `values` includes the own value once. */
export function percentAbove(own: number, values: number[]): number {
  if (values.length < 2) return 0;
  return Math.round((values.filter((value) => value < own).length / (values.length - 1)) * 100);
}
