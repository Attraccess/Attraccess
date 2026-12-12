import type { SegmentKind } from '../lib/types';

/** Colours of the day timeline and its legend. */
export const SEGMENT_CLASS: Record<SegmentKind, string> = {
  free: 'rv:bg-success-soft',
  reserved: 'rv:bg-warning',
  maintenance: 'rv:bg-danger',
  unavailable: 'rv:bg-default',
  own: 'rv:bg-accent/40',
};
