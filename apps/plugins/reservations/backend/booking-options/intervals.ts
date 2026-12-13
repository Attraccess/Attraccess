import type { Occupant } from '../reservations/occupancy';
import { blockedSpan } from '../reservations/rules';

/** Half-open time span in epoch milliseconds. */
export interface Span {
  start: number;
  end: number;
}

/** Sorted spans without overlaps; touching ones are joined. */
export function merge(spans: Span[]): Span[] {
  const sorted = spans.filter((span) => span.start < span.end).sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

/** Index of the first merged span that ends after `at`. */
function firstEndingAfter(merged: readonly Span[], at: number): number {
  let low = 0;
  let high = merged.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (merged[middle].end > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function overlapsAny(merged: readonly Span[], span: Span): boolean {
  const next = merged[firstEndingAfter(merged, span.start)];
  return next !== undefined && next.start < span.end;
}

/**
 * Whether one of the spans contains all of `span`. They are sorted but may touch, or overlap: an opening time that ends
 * in the hour a clock change skips reaches into the next one.
 */
export function isContained(sorted: readonly Span[], span: Span): boolean {
  for (let i = firstEndingAfter(sorted, span.start); i < sorted.length && sorted[i].start <= span.start; i += 1) {
    if (span.end <= sorted[i].end) return true;
  }
  return false;
}

export const spanOf = (occupant: Occupant): Span => {
  const { start, end } = blockedSpan(occupant);
  return { start: start.getTime(), end: end.getTime() };
};

/**
 * Where `userId` finds no free slot, with the rule of `SlotCheckService.assertFree`: any occupant on a single-slot
 * resource; on a shared one where `limit` occupants overlap, and wherever the person has a booking already.
 */
export function takenSpans(occupants: readonly Occupant[], limit: number, userId: number): Span[] {
  if (limit <= 1) return merge(occupants.map(spanOf));
  const events = occupants.flatMap((occupant) => {
    const { start, end } = spanOf(occupant);
    return [
      { at: start, by: 1 },
      { at: end, by: -1 },
    ];
  });
  // Ends before starts at the same instant.
  events.sort((a, b) => a.at - b.at || a.by - b.by);
  const full: Span[] = [];
  let open = 0;
  let since = 0;
  for (const { at, by } of events) {
    const wasFull = open >= limit;
    open += by;
    if (!wasFull && open >= limit) since = at;
    if (wasFull && open < limit) full.push({ start: since, end: at });
  }
  return merge([...full, ...occupants.filter((occupant) => occupant.userId === userId).map(spanOf)]);
}
