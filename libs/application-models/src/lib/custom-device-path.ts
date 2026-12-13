/** A key that stands in a path as it is. Any other one needs quotes: `.`, `[` and `]` separate the steps. */
const PLAIN_KEY = /^[^.[\]]+$/;

const quotesFor = (key: string): '"' | "'" | null => (!key.includes('"') ? '"' : !key.includes("'") ? "'" : null);

/**
 * Adds a step to a place in a JSON text, as a device definition writes it: `ENERGY.Power`, `sensors[0].value`,
 * `["1-0:1.8.0"].value`. Null for a key that no path can hold.
 */
export function addValuePathStep(path: string, step: string | number): string | null {
  if (typeof step === 'number') return `${path}[${step}]`;
  if (PLAIN_KEY.test(step) && step.trim() === step) return path === '' ? step : `${path}.${step}`;
  const quote = quotesFor(step);
  return quote && `${path}[${quote}${step}${quote}]`;
}
