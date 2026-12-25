// Matches the filaments of a file with the slots of the printer: only when there is exactly one good choice.
import type { MaterialSlot } from '../drivers/contract';
import type { SlicedFilament } from '../files/sliced-file';

const sameType = (filament: SlicedFilament, slot: MaterialSlot): boolean =>
  !filament.type || !slot.type || filament.type.toLowerCase() === slot.type.toLowerCase();

const rgb = (color: string): number[] => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));

/** Squared distance of two `#rrggbb` colours; small means they look alike. */
const distance = (a: string, b: string): number =>
  rgb(a).reduce((sum, value, index) => sum + (value - rgb(b)[index]) ** 2, 0);

const CLOSE = 3 * 40 ** 2;

/**
 * The slot per filament of the file (-1 for filaments the plate does not use), or null when a person has to choose.
 */
export function matchMaterials(filaments: SlicedFilament[], slots: MaterialSlot[]): number[] | null {
  const loaded = slots.filter((slot) => slot.loaded);
  if (filaments.length === 0) return loaded.length === 1 ? [loaded[0].slot] : null;
  const mapping = new Array<number>(Math.max(...filaments.map((item) => item.index)) + 1).fill(-1);
  for (const filament of filaments) {
    let candidates = loaded.filter((slot) => sameType(filament, slot));
    const color = filament.color;
    if (color && candidates.length > 1)
      candidates = candidates.filter((slot) => slot.color !== null && distance(slot.color, color) <= CLOSE);
    if (candidates.length !== 1) return null;
    mapping[filament.index] = candidates[0].slot;
  }
  return mapping;
}
