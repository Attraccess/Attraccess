// What the tile says about a spool.
import { nearestColor } from '../../../shared/filament/filaments';
import { slotLabel } from '../../../shared/filament/layout';
import type { MaterialSlot } from '../../drivers/contract';
import { text, type Lang } from '../texts';

/** For example `PETG orange`. */
export function materialName(lang: Lang, slot: Pick<MaterialSlot, 'type' | 'color'>): string {
  const color = nearestColor(slot.color);
  const words = [slot.type, color && text(lang, color).toLowerCase()].filter(Boolean);
  return words.join(' ') || text(lang, 'unknownMaterial');
}

export const spoolName = (lang: Lang, slot: MaterialSlot, glue = ': '): string =>
  `${slotLabel(slot)}${glue}${materialName(lang, slot)}`;

/** What is left on the spool, as far as the printer tells it. */
export function amountLeft(lang: Lang, { remainingGrams: grams, remainingPercent: percent }: MaterialSlot) {
  if (grams) return text(lang, 'remaining', { v: `${Math.round(grams)} g` });
  return typeof percent === 'number' ? text(lang, 'remaining', { v: `${Math.round(percent)} %` }) : null;
}
