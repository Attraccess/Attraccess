import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { slotName } from '../shared/slotName';

/** `AMS 1 · PLA`: two spools of one material are told apart by more than their colour. */
export function filamentName(
  filament: SliceStats['filaments'][number],
  slots: SlicerContext['slots'],
  t: (key: string) => string,
): string {
  const slot = slots.find((item) => item.slot === filament.slot);
  return [slot && slotName(slot.name, t), filament.type].filter(Boolean).join(' · ');
}
