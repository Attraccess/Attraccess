// Matches the filaments of a file with the slots of the printer: only when there is exactly one good choice.
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot } from '../drivers/contract';
import { isFilamentIndex, MAX_FILAMENTS } from '../files/limits';
import type { SlicedFilament } from '../files/sliced-file';

const sameType = (filament: SlicedFilament, slot: MaterialSlot): boolean =>
  !filament.type || !slot.type || filament.type.toLowerCase() === slot.type.toLowerCase();

const rgb = (color: string | null): number[] | null =>
  color ? [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)) : null;

/** Squared distance of two colours; small means they look alike. */
const distance = (a: number[], b: number[]): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

const CLOSE = 3 * 40 ** 2;

/** Whether a mapping takes material from the external spool and the changer, which no print can. */
export const mixesSpools = (mapping: readonly number[]): boolean => {
  const used = mapping.filter((slot) => slot >= 0);
  return used.includes(EXTERNAL_SPOOL_SLOT) && used.some((slot) => slot !== EXTERNAL_SPOOL_SLOT);
};

/**
 * What a person chose, reduced to the filaments the plate uses (a file that names none uses the first); null when one of
 * them has no slot of this printer.
 */
export function checkedMapping(
  filaments: SlicedFilament[],
  slots: MaterialSlot[],
  chosen: readonly number[],
): number[] | null {
  const used = filaments.length ? filaments.map((filament) => filament?.index) : [0];
  if (used.length > MAX_FILAMENTS || !used.every(isFilamentIndex)) return null;
  if (!used.every((index) => slots.some((slot) => slot.slot === chosen[index]))) return null;
  return Array.from({ length: Math.max(...used) + 1 }, (_, index) => (used.includes(index) ? chosen[index] : -1));
}

/** Two filaments that would print in the same colour although the file wants different ones. */
function mergesColors(filaments: SlicedFilament[], mapping: readonly number[]): boolean {
  const used = filaments.map(({ index, color }) => ({ slot: mapping[index], color: rgb(color) }));
  return used.some((a) =>
    used.some((b) => a.slot === b.slot && a.color && b.color && distance(a.color, b.color) > CLOSE),
  );
}

/**
 * The slot per filament of the file (-1 for filaments the plate does not use), or null when a person has to choose.
 * Stored files may hold anything an earlier version read: filaments with an impossible position match nothing.
 */
export function matchMaterials(filaments: SlicedFilament[], slots: MaterialSlot[]): number[] | null {
  const loaded = slots.filter((slot) => slot.loaded).map((slot) => ({ ...slot, rgb: rgb(slot.color) }));
  if (filaments.length === 0) return loaded.length === 1 ? [loaded[0].slot] : null;
  if (filaments.length > MAX_FILAMENTS || !filaments.every((item) => isFilamentIndex(item?.index))) return null;
  const mapping = new Array<number>(Math.max(...filaments.map((item) => item.index)) + 1).fill(-1);
  for (const filament of filaments) {
    let candidates = loaded.filter((slot) => sameType(filament, slot));
    const color = rgb(filament.color);
    if (color && candidates.length > 1)
      candidates = candidates.filter((slot) => slot.rgb !== null && distance(slot.rgb, color) <= CLOSE);
    if (candidates.length !== 1) return null;
    mapping[filament.index] = candidates[0].slot;
  }
  return mergesColors(filaments, mapping) || mixesSpools(mapping) ? null : mapping;
}

/** Whether a slot holds what a filament of the file is: the same type and a close colour, as far as both are known. */
export function holds(slot: MaterialSlot, filament: SlicedFilament): boolean {
  const wanted = rgb(filament.color);
  const there = rgb(slot.color);
  return sameType(filament, slot) && (!wanted || !there || distance(wanted, there) <= CLOSE);
}

/**
 * The slots chosen when the file was sliced, as long as each still holds the material it was sliced for; otherwise
 * null and the slots are matched again.
 */
function usableMapping(saved: unknown, filaments: SlicedFilament[], slots: MaterialSlot[]): number[] | null {
  if (!Array.isArray(saved) || saved.length === 0) return null;
  const mapping = saved.map(Number);
  const loaded = new Map(slots.filter((slot) => slot.loaded).map((slot) => [slot.slot, slot]));
  if (!mapping.every((slot) => slot === -1 || loaded.has(slot))) return null;
  const changed = filaments.some((filament) => {
    const slot = loaded.get(mapping[filament?.index]);
    return !!slot && !holds(slot, filament);
  });
  return changed ? null : mapping;
}

/** What a start without a choice of its own takes: the slots of the slice while they still fit, else a clear match. */
export const suggestedMapping = (saved: unknown, filaments: SlicedFilament[], slots: MaterialSlot[]): number[] | null =>
  usableMapping(saved, filaments, slots) ?? matchMaterials(filaments, slots);
