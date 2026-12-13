// How many bookings run at the same time, for the slot counts of the availability timeline.
import type { Reservation } from './types';

const MINUTE_MS = 60_000;

export interface Span {
  start: number;
  end: number;
}

/**
 * What a booking keeps busy, buffers included, in epoch ms: its time and the requested new one. Where the two overlap or
 * touch they are one span, because the booking takes one slot only.
 */
export function blockedSpansOf(reservation: Reservation): Span[] {
  const spans = [reservation, reservation.change].flatMap((time) =>
    time
      ? [
          {
            start: new Date(time.startTime).getTime() - reservation.bufferBeforeMinutes * MINUTE_MS,
            end: new Date(time.endTime).getTime() + reservation.bufferAfterMinutes * MINUTE_MS,
          },
        ]
      : [],
  );
  spans.sort((a, b) => a.start - b.start);
  const [first, second] = spans;
  if (!second || second.start > first.end) return spans;
  return [{ start: first.start, end: Math.max(first.end, second.end) }];
}

/** Highest number of spans running at the same instant inside [from, to); touching spans do not overlap. */
export function peakConcurrency(spans: Span[], from: number, to: number): number {
  const events = spans
    .map((span) => ({ start: Math.max(span.start, from), end: Math.min(span.end, to) }))
    .filter((span) => span.start < span.end)
    .flatMap((span) => [
      { at: span.start, delta: 1 },
      { at: span.end, delta: -1 },
    ]);
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let current = 0;
  let peak = 0;
  for (const event of events) {
    current += event.delta;
    peak = Math.max(peak, current);
  }
  return peak;
}
