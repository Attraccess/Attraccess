// How the slots of a printer are laid out for people: the spools of a changer four at a time, the external spool
// beside them. The page and the reader draw the same picture.
import { EXTERNAL_SPOOL_SLOT } from '../slicer/colors';

export interface AnySlot {
  slot: number;
  name: string;
  loaded: boolean;
  active?: boolean;
  type: string | null;
  color: string | null;
  changer?: number | null;
}

export interface AnyChanger {
  id: number;
  name: string;
}

/** Up to four spools beside each other. */
export interface SlotUnit<S, C> {
  key: string;
  /** On the switch between units: `AMS A`, `HT-A`, or the places in a long changer, `5–8`. */
  label: string;
  changer: C | null;
  slots: S[];
}

export interface SlotLayout<S, C> {
  units: SlotUnit<S, C>[];
  external: S | null;
}

/** Short enough for a small spool. */
const EXTERNAL_LABEL = 'Ext';
const PER_UNIT = 4;

export const isExternalSlot = ({ slot }: { slot: number }): boolean => slot === EXTERNAL_SPOOL_SLOT;

export const slotLabel = (slot: { slot: number; name: string }): string =>
  isExternalSlot(slot) ? EXTERNAL_LABEL : slot.name;

/** `A1` is in unit A; an AMS HT, which holds one spool, is called like that spool. */
const unitLabel = (slots: AnySlot[]): string => (slots.length === 1 ? slots[0].name : `AMS ${slots[0].name.charAt(0)}`);

export function layoutOf<S extends AnySlot, C extends AnyChanger>(
  materials: readonly S[],
  changers: readonly C[],
): SlotLayout<S, C> {
  const external = materials.find(isExternalSlot) ?? null;
  const rest = materials.filter((slot) => slot !== external);
  const known = changers.flatMap((changer) => {
    const slots = rest.filter((slot) => slot.changer === changer.id);
    return slots.length ? [{ key: `changer-${changer.id}`, label: unitLabel(slots), changer, slots }] : [];
  });
  // A changer that is no device of its own, as on Klipper, may have many slots.
  const others = rest.filter((slot) => !known.some((unit) => unit.slots.includes(slot)));
  const pages = Array.from({ length: Math.ceil(others.length / PER_UNIT) }, (_, page) => {
    const slots = others.slice(page * PER_UNIT, (page + 1) * PER_UNIT);
    const first = page * PER_UNIT + 1;
    return { key: `slots-${first}`, label: `${first}–${first + slots.length - 1}`, changer: null, slots };
  });
  return { units: [...known, ...pages], external };
}

/** Where the unit to show is: the one somebody chose, else the one in use, else the first. */
export function indexOfShown<S extends AnySlot, C>(
  units: readonly SlotUnit<S, C>[],
  chosen: string | null | undefined,
) {
  const at = units.findIndex(({ key }) => key === chosen);
  const used = units.findIndex(({ slots }) => slots.some((slot) => slot.active));
  return Math.max(0, at >= 0 ? at : used);
}

/** Whether filament comes from there: what is not known of the external spool may still hang on its holder. */
export const isFilled = (slot: AnySlot): boolean => slot.loaded || !!slot.active;

/** Where the filament of a slot leaves it, as a share of the width: every unit is four spools wide, the holder one. */
export function lineOffset(at: number, inUnit: number, hasExternal: boolean): number {
  const columns = PER_UNIT + (hasExternal ? 1 : 0);
  return ((PER_UNIT - inUnit) / 2 + at + 0.5) / columns;
}
