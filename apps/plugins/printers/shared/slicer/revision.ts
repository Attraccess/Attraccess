// What is kept of a file is taken apart into what every printer shares and what one keeps of its own, and each part
// has a revision. A save names the one it started from, so no tab silently replaces what another stored. Both sides
// work it out alike: the editor also has to name a save it got no answer to.
import { isPrinterOption } from './options';
import type { CommonChoices, CommonObject, PlateObject, PlateSpot, SliceChoices } from './types';

export const commonObject = ({ id, meshId, name, rotation, scale }: PlateObject): CommonObject => ({
  id,
  meshId,
  name,
  rotation,
  scale,
});

export const spotOf = ({ x, y, slot, paintSlots }: PlateObject): PlateSpot => ({ x, y, slot, paintSlots });

/** The common choices, and the printer's own: its material and its part of "More options". */
export function splitChoices({ material, advanced, ...rest }: SliceChoices) {
  const entries = Object.entries(advanced);
  const common: CommonChoices = {
    ...rest,
    advanced: Object.fromEntries(entries.filter(([key]) => !isPrinterOption(key))),
  };
  return { common, material, printer: Object.fromEntries(entries.filter(([key]) => isPrinterOption(key))) };
}

/** Keys in a fixed order: the database does not keep the order a JSON value was written in. */
export const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
};

/** 53 bits (cyrb53): enough to tell the versions of one file apart, and the same in every browser. */
function digest(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * The printer's part while nothing is stored for the printer. What it shows then is taken from the plate used last and
 * may move with every change on another printer, so it is not what a change is compared with.
 */
const UNSTORED = 'new';

export const isUnstored = (revision: string): boolean => revision.endsWith(`.${UNSTORED}`);

/** `<common>.<printer's own>` of a file as it stands on one printer; `isNew`: nothing is stored for that printer. */
export function revisionOf(objects: readonly PlateObject[], choices: SliceChoices, isNew = false): string {
  const { common, material, printer } = splitChoices(choices);
  const spots = Object.fromEntries(objects.map((object) => [object.id, spotOf(object)]));
  const own = isNew ? UNSTORED : digest(canonical([spots, material, printer]));
  return `${digest(canonical([objects.map(commonObject), common]))}.${own}`;
}

/**
 * Whether a save that started from one of `revisions` may replace what is stored. `isNew`: nothing is stored for the
 * printer, so only the common part can be replaced by mistake.
 */
export function isCurrent(stored: string, isNew: boolean, revisions: readonly string[]): boolean {
  const [common, printer] = stored.split('.');
  return revisions.some((revision) => {
    const [ownCommon, ownPrinter] = revision.split('.');
    return ownCommon === common && (isNew || ownPrinter === printer);
  });
}
