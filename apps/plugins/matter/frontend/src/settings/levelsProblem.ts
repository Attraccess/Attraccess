export type LevelsProblem = 'warning' | 'critical' | 'order' | null;

/** Whole percents with 0 < critical < warning ≤ 100; what is wrong first, null when the levels can be saved. */
export function levelsProblem(warning: string, critical: string): LevelsProblem {
  const whole = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : Number.NaN);
  const w = whole(warning);
  const c = whole(critical);
  if (!(w >= 1 && w <= 100)) return 'warning';
  if (!(c >= 1 && c <= 99)) return 'critical';
  return c < w ? null : 'order';
}
