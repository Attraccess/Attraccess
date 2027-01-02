// Which filaments of a plate need a material slot and which slots can be chosen, as the server checks it on start.
import type { MachineView, MaterialSlot, Plate } from '../api';

type Filament = Plate['filaments'][number];

/** Stands for the material of a file that does not name its filaments. */
const UNNAMED: Filament = { index: 0, type: null, color: null, grams: null };

/** The loaded slots; all of them when the printer reports none as loaded, as with a spool without a chip. */
export function offeredSlots(view: MachineView): MaterialSlot[] {
  if (!view.capabilities.includes('materials')) return [];
  const loaded = view.materials.filter((slot) => slot.loaded);
  return loaded.length > 0 ? loaded : view.materials;
}

/** The filaments that need a slot; none on a printer without a choice of materials. */
export function filamentsToMap(plate: Plate | null, slots: MaterialSlot[]): Filament[] {
  if (!plate || slots.length === 0) return [];
  return plate.filaments.length > 0 ? plate.filaments : [UNNAMED];
}

const fits = (filament: Filament, slot: MaterialSlot): boolean =>
  !filament.type || !slot.type || filament.type.toLowerCase() === slot.type.toLowerCase();

/** The slot of a filament nobody chose one for yet: the server's clear match, or the only one there is. */
export function suggestedSlot(
  plate: Plate | null,
  used: Filament[],
  slots: MaterialSlot[],
  index: number,
): number | undefined {
  const suggested = plate?.suggestedMapping?.[index];
  if (suggested !== undefined && suggested >= 0) return suggested;
  return used.length === 1 && slots.length === 1 && fits(used[0], slots[0]) ? slots[0].slot : undefined;
}
