// Which loaded slot a colour of a model gets by itself; the editor shows the same choice the server makes.
import { HIGH_TEMPERATURE } from './materials';
import type { FilamentSlot, MeshInfo, PlateObject } from './types';

/** The slot of a spool that hangs beside a material changer; a print takes it or the changer, not both. */
export const EXTERNAL_SPOOL_SLOT = 254;

const rgb = (color: string): number[] => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) || 0);

/** How different two colours are; 0 for the same. */
export const colorDistance = (a: string, b: string): number =>
  rgb(a).reduce((sum, value, index) => sum + (value - rgb(b)[index]) ** 2, 0);

/** The slot of the changer that looks most like `color`, or its first one; null without slots. */
export function autoSlot(color: string | null, slots: readonly FilamentSlot[]): number | null {
  const changer = slots.filter((slot) => slot.slot !== EXTERNAL_SPOOL_SLOT);
  const candidates = changer.length > 0 ? changer : slots;
  if (candidates.length === 0) return null;
  if (!color) return candidates[0].slot;
  const score = (slot: FilamentSlot) => (slot.color ? colorDistance(slot.color, color) : Number.MAX_SAFE_INTEGER);
  return [...candidates].sort((a, b) => score(a) - score(b))[0].slot;
}

type Objects = readonly Pick<PlateObject, 'meshId' | 'slot' | 'paintSlots'>[];
type MeshColors = (meshId: string) => Pick<MeshInfo, 'color' | 'paintColors'> | undefined;

/** Every colour of the plate with the slot a person chose for it. */
export const colorUses = (objects: Objects, meshOf: MeshColors): { chosen: number | null; color: string | null }[] =>
  objects.flatMap((object) => {
    const mesh = meshOf(object.meshId);
    if (!mesh) return [];
    return [
      { chosen: object.slot, color: mesh.color },
      ...mesh.paintColors.map((color, index) => ({ chosen: object.paintSlots[index] ?? null, color })),
    ];
  });

/** Whether a print would take both the changer and the spool beside it, which no printer can. */
export const mixesSpools = (mapping: readonly number[]): boolean => {
  const used = mapping.filter((slot) => slot >= 0);
  return used.includes(EXTERNAL_SPOOL_SLOT) && used.some((slot) => slot !== EXTERNAL_SPOOL_SLOT);
};

/** Two slots with the same colour print alike. */
export const printedColor = (slot: FilamentSlot): string => slot.color?.toLowerCase() ?? `slot ${slot.slot}`;

/**
 * The slot each colour of the plate prints in: the chosen one while it is loaded, else one that looks alike. Different
 * colours of the file keep apart as long as there are spools for them, without mixing high and low temperature
 * materials. Slots that are not `usable` are only taken when nothing else is loaded.
 */
export function slotPicker(
  objects: Objects,
  meshOf: MeshColors,
  slots: readonly FilamentSlot[],
  usable: (slot: FilamentSlot) => boolean = () => true,
): (chosen: number | null, color: string | null) => number | null {
  const changer = slots.filter((slot) => slot.slot !== EXTERNAL_SPOOL_SLOT);
  const usual = changer.length > 0 ? changer : slots;
  const candidates = usual.some(usable) ? usual.filter(usable) : usual;
  const isHot = (slot: FilamentSlot) => HIGH_TEMPERATURE.test(slot.type ?? '');
  const loaded = (chosen: number | null) => slots.find((slot) => slot.slot === chosen);
  /** Which colours of the file each printed colour already stands for. */
  const taken = new Map<string, Set<string>>();
  let hot: boolean | null = null;
  const take = (slot: FilamentSlot, color: string) => {
    hot ??= isHot(slot);
    taken.set(printedColor(slot), (taken.get(printedColor(slot)) ?? new Set()).add(color));
  };
  const uses = colorUses(objects, meshOf);
  for (const { chosen, color } of uses) {
    const slot = loaded(chosen);
    if (slot && color) take(slot, color.toLowerCase());
  }
  const colors = [
    ...new Set(uses.flatMap(({ chosen, color }) => (color && !loaded(chosen) ? [color.toLowerCase()] : []))),
  ];
  // The most alike pairs first.
  const pairs = colors
    .flatMap((color) =>
      candidates.map((slot) => ({
        color,
        slot,
        score: slot.color ? colorDistance(slot.color, color) : Number.MAX_SAFE_INTEGER,
      })),
    )
    .sort((a, b) => a.score - b.score);
  const assigned = new Map<string, number>();
  for (const { color, slot } of pairs) {
    if (assigned.has(color) || (hot !== null && isHot(slot) !== hot)) continue;
    if ([...(taken.get(printedColor(slot)) ?? [])].some((other) => other !== color)) continue;
    assigned.set(color, slot.slot);
    take(slot, color);
  }
  const alike = candidates.filter((slot) => hot === null || isHot(slot) === hot);
  return (chosen, color) =>
    loaded(chosen)?.slot ??
    (color ? assigned.get(color.toLowerCase()) : undefined) ??
    autoSlot(color, alike.length > 0 ? alike : candidates);
}

/** Whether different colours of the file print in the same colour. */
export function mergesColors(
  objects: Objects,
  meshOf: MeshColors,
  slots: readonly FilamentSlot[],
  pick: (chosen: number | null, color: string | null) => number | null,
): boolean {
  const printed = new Map<string, string>();
  return colorUses(objects, meshOf).some(({ chosen, color }) => {
    const slot = slots.find((item) => item.slot === pick(chosen, color));
    if (!slot || !color) return false;
    const other = printed.get(printedColor(slot));
    printed.set(printedColor(slot), color.toLowerCase());
    return other !== undefined && other !== color.toLowerCase();
  });
}
