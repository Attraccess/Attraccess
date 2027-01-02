// What is kept of a file is taken apart into what every printer shares and what one keeps of its own, and each part
// has a revision. A save names the one it started from, so no tab silently replaces what another stored. A revision
// stands for the content and for the write that made it, so a change that is undone elsewhere does not bring an old
// revision back. A writer whose answer got lost knows its own writes by the ids it gave them.
import { isPrinterOption } from './options';
import type {
  CommonChoices,
  CommonObject,
  PlateObject,
  PlateSpot,
  PrinterChoices,
  SliceChoices,
  WriteIds,
} from './types';

export const commonObject = ({ id, meshId, name, rotation, scale }: PlateObject): CommonObject => ({
  id,
  meshId,
  name,
  rotation,
  scale,
});

export const spotOf = ({ x, y, slot, paintSlots }: PlateObject): PlateSpot => ({ x, y, slot, paintSlots });

/** The common choices, and the printer's own: its nozzle, plate and profiles, and its part of "More options". */
export function splitChoices({ quality, strength, supports, advanced, ...choices }: SliceChoices) {
  const entries = Object.entries(advanced);
  const { nozzle, plate, process, profileStrength, filaments } = choices;
  const common: CommonChoices = {
    quality,
    strength,
    supports,
    advanced: Object.fromEntries(entries.filter(([key]) => !isPrinterOption(key))),
  };
  const own: PrinterChoices = { nozzle, plate, process, profileStrength, filaments };
  return { common, own, printer: Object.fromEntries(entries.filter(([key]) => isPrinterOption(key))) };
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

/** What all printers share, for telling whether a write changes it. */
export const commonContent = (objects: readonly PlateObject[], choices: SliceChoices): string =>
  canonical([objects.map(commonObject), splitChoices(choices).common]);

/** What one printer keeps of its own, for telling whether a write changes it. */
export function printerContent(objects: readonly PlateObject[], choices: SliceChoices): string {
  const { own, printer } = splitChoices(choices);
  const spots = Object.fromEntries(objects.map((object) => [object.id, spotOf(object)]));
  return canonical([spots, own, printer]);
}

/**
 * The printer's part while nothing is stored for the printer. What it shows then is taken from the plate used last and
 * may move with every change on another printer, so it is not what a change is compared with.
 */
const UNSTORED = 'new';

export const isUnstored = (revision: string): boolean => revision.endsWith(`.${UNSTORED}`);

const NO_WRITES: WriteIds = { common: null, printer: null };

/** `<common>.<printer's own>` of a file as it stands on one printer; `isNew`: nothing is stored for that printer. */
export function revisionOf(
  objects: readonly PlateObject[],
  choices: SliceChoices,
  isNew = false,
  writes: WriteIds = NO_WRITES,
): string {
  const own = isNew ? UNSTORED : digest(canonical([printerContent(objects, choices), writes.printer]));
  return `${digest(canonical([commonContent(objects, choices), writes.common]))}.${own}`;
}

/**
 * Whether a save that started from the revision `from` may replace what is stored: each part is still the one it
 * started from, or was written last by a save of the same editor that got no answer (`unanswered`, their ids).
 * `isNew`: nothing is stored for the printer, so only the common part can be replaced by mistake.
 */
export function isCurrent(
  stored: { revision: string; writes: WriteIds; isNew: boolean },
  from: string,
  unanswered: readonly string[] = [],
): boolean {
  const [common, printer] = stored.revision.split('.');
  const [fromCommon, fromPrinter] = from.split('.');
  const isOwn = (id: string | null) => id !== null && unanswered.includes(id);
  return (
    (fromCommon === common || isOwn(stored.writes.common)) &&
    (stored.isNew || fromPrinter === printer || isOwn(stored.writes.printer))
  );
}

/** As long as the column for it; a longer chain stands for something nobody knows. */
export const MAX_STAMP = 400;

/**
 * What an added model stamps on what all printers share. An upload takes no revision: when its sender had not seen what
 * it is added to (`seen` is the write it knows of), that write is named behind the upload's own id.
 */
export function uploadStamp(id: string, before: string | null, seen: string | null): string {
  if (before === seen) return id;
  const stamp = `${id}:${before ?? ''}`;
  return stamp.length > MAX_STAMP ? `${id}:?` : stamp;
}

/**
 * Whether what bears the write `stamp` holds nothing but what an editor saw (`seen`) or sent without an answer
 * (`saves`, `uploads`: the ids it gave them).
 */
export function isOwnWrite(
  stamp: string | null,
  seen: string | null,
  saves: readonly string[],
  uploads: readonly string[],
): boolean {
  if (stamp === seen) return true;
  if (stamp === null) return false;
  if (saves.includes(stamp)) return true;
  const [id, ...before] = stamp.split(':');
  if (!uploads.includes(id)) return false;
  return before.length === 0 || isOwnWrite(before.join(':') || null, seen, saves, uploads);
}
