// "Print my file" when the slots do not match clearly: one question per filament of the file.
import type { ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import { nearestColor } from '../../shared/filament/filaments';
import { isExternalSlot } from '../../shared/filament/layout';
import { holds, suggestedMapping } from '../control/materials';
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot, type PrinterSnapshot } from '../drivers/contract';
import type { SlicedFilament } from '../files/sliced-file';
import { platesOf } from '../files/plates-of';
import type { FileRow } from '../storage';
import { button, column, line, paged } from './nodes';
import type { FileState } from './screens';
import { text, type Lang } from './texts';

const SLOTS_PER_PAGE = 4;

/** For example `PLA, Black`. */
function materialText(lang: Lang, slot: Pick<MaterialSlot, 'type' | 'color' | 'loaded'>): string {
  const color = nearestColor(slot.color);
  const known = [slot.type, color && text(lang, color)].filter(Boolean).join(', ');
  return known || text(lang, slot.loaded ? 'slotUnknown' : 'slotEmpty');
}

const slotText = (lang: Lang, slot: MaterialSlot): string =>
  `${isExternalSlot(slot) ? text(lang, 'externalSpool') : slot.name}: ${materialText(lang, slot)}`;

/** Stands for the material of a file that does not name its filaments. */
const UNNAMED: SlicedFilament = { index: 0, type: null, color: null, grams: null };

/** The loaded slots; all of them when the printer reports none as loaded. */
function offered({ capabilities, materials }: PrinterSnapshot): MaterialSlot[] {
  if (!capabilities.has('materials')) return [];
  const loaded = materials.filter((slot) => slot.loaded);
  return loaded.length ? loaded : materials;
}

export interface SlotQuestion {
  filament: SlicedFilament;
  /** Which of how many. */
  position: number;
  count: number;
  slots: MaterialSlot[];
}

/** The next filament somebody has to choose a slot for; null when the file can start with what is known. */
export function slotQuestion(
  file: FileRow,
  snapshot: PrinterSnapshot,
  mapping: number[] | undefined,
): SlotQuestion | null {
  const slots = offered(snapshot);
  const plate = platesOf(file)[0];
  if (!slots.length || !plate) return null;
  if (!mapping && suggestedMapping(file.slotMapping, plate.filaments, snapshot.materials)) return null;
  const used = plate.filaments.length ? plate.filaments : [UNNAMED];
  const position = used.findIndex(({ index }) => (mapping?.[index] ?? -1) < 0);
  if (position < 0) return null;
  // A print takes either the external spool or the changer.
  const first = mapping?.find((slot) => slot >= 0);
  const fits = (slot: MaterialSlot) =>
    first === undefined || (slot.slot === EXTERNAL_SPOOL_SLOT) === (first === EXTERNAL_SPOOL_SLOT);
  return { filament: used[position], position, count: used.length, slots: slots.filter(fits) };
}

/** The mapping with the answer to the question that is open. */
export function answered(question: SlotQuestion, mapping: number[] | undefined, slot: number): number[] {
  const { index } = question.filament;
  const next = Array.from({ length: Math.max(index + 1, mapping?.length ?? 0) }, (_, at) => mapping?.[at] ?? -1);
  next[index] = slot;
  return next;
}

export function slotQuestionScreen(lang: Lang, question: SlotQuestion, state: FileState, page: number): ReaderUiScreen {
  const { filament, position, count, slots } = question;
  const { shown, paging } = paged(lang, 'pick-page', slots, page, SLOTS_PER_PAGE);
  const wanted =
    filament.type || filament.color
      ? materialText(lang, { type: filament.type, color: filament.color, loaded: true })
      : text(lang, 'colorNumber', { n: filament.index + 1 });
  return {
    key: 'pick',
    title: count > 1 ? text(lang, 'colorOf', { n: position + 1, m: count }) : text(lang, 'material'),
    body: column([
      line(text(lang, 'slotFor', { v: wanted })),
      ...shown.map((slot) =>
        button('pick', slotText(lang, slot), 'secondary', { value: slot.slot, selected: holds(slot, filament) }),
      ),
      ...paging,
    ]),
    back: 'action',
    state,
  };
}
