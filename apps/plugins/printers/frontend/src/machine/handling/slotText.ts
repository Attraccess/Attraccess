import { nearestColor } from '../../../../shared/filament/filaments';
import type { MaterialSlot } from '../../api';
import { formatGrams } from '../../shared/format';

type Translate = (key: string, values?: Record<string, unknown>) => string;

/** For example `PLA, Black`: the colour in words, for people who cannot tell the dots apart. */
export function materialText(slot: MaterialSlot, t: Translate): string {
  const color = nearestColor(slot.color);
  const known = [slot.type, color && t(`colors.${color}`)].filter(Boolean).join(', ');
  return known || t(slot.loaded || slot.active ? 'card.unknownMaterial' : 'filament.empty');
}

/** What is left on the spool, as far as the printer knows. */
export function remainingText(slot: MaterialSlot, t: Translate, language: string): string | null {
  const { remainingGrams: grams, remainingPercent: percent } = slot;
  if (grams) return t('filament.remaining', { amount: formatGrams(grams, language) });
  return typeof percent === 'number' ? t('filament.remaining', { amount: `${Math.round(percent)} %` }) : null;
}
