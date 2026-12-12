import type { SegmentKind } from '../lib/types';

/**
 * Colours of the day timeline and its legend. The same as on the resource's card, where orange means that a booking
 * waits; hatched, so that time nobody can book also differs from free time without colours.
 */
export const SEGMENT_CLASS: Record<SegmentKind, string> = {
  free: 'rv:bg-success-soft',
  reserved: 'rv:bg-muted',
  maintenance: 'rv:bg-danger',
  unavailable: 'rv:bg-default rv:bg-[repeating-linear-gradient(135deg,var(--muted)_0_1px,transparent_1px_6px)]',
  own: 'rv:bg-accent/40',
};
