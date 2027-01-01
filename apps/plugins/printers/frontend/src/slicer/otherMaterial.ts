import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';

/** Where a finished slice expects another material than the printer has loaded now; null when all is as it was. */
export function otherMaterial(
  stats: SliceStats | null,
  { slots, spool }: Pick<SlicerContext, 'slots' | 'spool'>,
): { sliced: string; loaded: string } | null {
  for (const { slot, type } of stats?.filaments ?? []) {
    const loaded = slot === null ? spool : slots.find((item) => item.slot === slot);
    if (type && loaded?.type && loaded.type.toLowerCase() !== type.toLowerCase())
      return { sliced: type, loaded: loaded.type };
  }
  return null;
}
