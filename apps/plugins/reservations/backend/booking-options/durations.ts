import type { ResourceSettings } from '../settings/settings.model';

export type DurationRules = Pick<ResourceSettings, 'timeStepMinutes' | 'minDurationMinutes' | 'maxDurationMinutes'>;

const HOUR = 60;
const DAY = 24 * HOUR;
const PRESET_BASES = [30, HOUR, 2 * HOUR, 4 * HOUR];
const DEFAULT_DURATION = HOUR;
const MAX_PRESETS = 4;

/** Shortest and longest duration that is a multiple of the step. */
export function durationBounds(rules: DurationRules): { min: number; max: number } {
  const step = rules.timeStepMinutes;
  const min = Math.ceil(rules.minDurationMinutes / step) * step;
  return { min, max: Math.max(min, Math.floor(rules.maxDurationMinutes / step) * step) };
}

/** The valid duration closest to `minutes`. */
export function nearestDuration(rules: DurationRules, minutes: number): number {
  const { min, max } = durationBounds(rules);
  const step = rules.timeStepMinutes;
  return Math.min(max, Math.max(min, Math.round(minutes / step) * step));
}

/**
 * Up to four durations to pick with one tap: 30 min, 1 h, 2 h and 4 h as far as the rules allow them (moved to the
 * closest valid duration), filled up with longer ones where the resource is booked for longer.
 */
export function durationPresets(rules: DurationRules): number[] {
  const { max } = durationBounds(rules);
  const presets = new Set(PRESET_BASES.map((base) => nearestDuration(rules, base)));
  for (let longer = Math.max(...presets) * 2; presets.size < MAX_PRESETS; longer *= 2) {
    presets.add(nearestDuration(rules, longer));
    if (longer >= max) break;
  }
  return [...presets].sort((a, b) => a - b).slice(0, MAX_PRESETS);
}

export const defaultDuration = (rules: DurationRules): number => nearestDuration(rules, DEFAULT_DURATION);

/** Long durations move in bigger steps, so a week is not a hundred taps away. */
function strideAt(duration: number, step: number): number {
  const wanted = duration >= DAY ? DAY : duration >= 4 * HOUR ? HOUR : step;
  return Math.ceil(wanted / step) * step;
}

/**
 * The next duration in direction `by` that `fits`; null when there is none. Tries the big step first and falls back to
 * the smallest one, so the last free quarter of an hour stays reachable. Down it goes as far as needed, so one tap
 * leads from a duration that is too long everywhere to the longest one there is room for.
 */
export function nextDuration(
  rules: DurationRules,
  from: number,
  by: 1 | -1,
  fits: (minutes: number) => boolean,
): number | null {
  const { min, max } = durationBounds(rules);
  const step = rules.timeStepMinutes;
  // Going down from a boundary uses the smaller stride below it: 4 h -> 3:45, not 3 h.
  const stride = strideAt(by > 0 ? from : from - 1, step);
  for (const size of new Set([stride, step])) {
    const next = by > 0 ? Math.floor(from / size) * size + size : Math.ceil(from / size) * size - size;
    if (next >= min && next <= max && fits(next)) return next;
  }
  return by < 0 ? longestBelow(from, { min, step }, fits) : null;
}

/** Whatever fits also fits when it is shorter, so halving finds the longest one without trying them all. */
function longestBelow(
  from: number,
  { min, step }: { min: number; step: number },
  fits: (minutes: number) => boolean,
): number | null {
  let low = min / step;
  let high = Math.ceil(from / step) - 1;
  if (high < low || !fits(min)) return null;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle * step)) low = middle;
    else high = middle - 1;
  }
  return low * step;
}
