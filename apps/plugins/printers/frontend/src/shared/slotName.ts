import { isExternalSlot } from '../../../shared/filament/layout';

/** A slot as the printer calls it; only the external spool has words to translate. */
export const slotName = (slot: { slot: number; name: string }, t: (key: string) => string): string =>
  isExternalSlot(slot) ? t('card.externalSpool') : slot.name;
