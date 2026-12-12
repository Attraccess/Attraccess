const DEDUPE_MS = 5000;

/** The reasons the API reports for a refused card; anything else reads as "other". */
const KNOWN = new Set([
  'no_introduction',
  'retraining_required',
  'not_permitted',
  'maintenance',
  'out_of_order',
  'in_use',
  'plugin_blocked',
  'unknown_card',
  'other',
]);
const PERSONAL = new Set(['no_introduction', 'retraining_required', 'not_permitted']);

export const releaseDeniedReason = (reason: string | null | undefined) =>
  reason && KNOWN.has(reason) ? reason : 'other';

/** Whether the reason talks about the card holder (and so needs a name or "You"). */
export const isPersonalReason = (reason: string) => PERSONAL.has(reason);

/**
 * Collapses a reader that retries: the same (resource, person, reason) shows one toast per 5 s. Returns whether to show.
 */
export function createDenialDeduper(now: () => number = Date.now) {
  const seen = new Map<string, number>();
  return (key: string): boolean => {
    const time = now();
    for (const [stored, at] of seen) if (time - at >= DEDUPE_MS) seen.delete(stored);
    if (seen.has(key)) return false;
    seen.set(key, time);
    return true;
  };
}
