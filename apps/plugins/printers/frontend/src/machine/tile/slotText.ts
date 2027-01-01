import { nearestColor } from '../../../../shared/filament/filaments';
import type { MaterialSlot } from '../../api';
import { formatGrams } from '../../shared/format';

type Translate = (key: string, values?: Record<string, unknown>) => string;

/** The colour in words, for people who cannot tell the spools apart. */
export function colorText(slot: MaterialSlot, t: Translate): string | null {
  const color = nearestColor(slot.color);
  return color && t(`colors.${color}`);
}

/** For example `PLA black`. */
export const materialText = (slot: MaterialSlot, t: Translate): string =>
  [slot.type, colorText(slot, t)?.toLocaleLowerCase()].filter(Boolean).join(' ') || t('card.unknownMaterial');

/** What is left on the spool, as far as the printer knows. */
export function remainingText(slot: MaterialSlot, t: Translate, language: string): string | null {
  const { remainingGrams: grams, remainingPercent: percent } = slot;
  if (grams) return t('filament.remaining', { amount: formatGrams(grams, language) });
  return typeof percent === 'number' ? t('filament.remaining', { amount: `${Math.round(percent)} %` }) : null;
}
