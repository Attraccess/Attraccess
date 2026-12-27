/** A material slot as the printer's driver names it; the external spool is the one name with words to translate. */
export const slotName = (name: string, t: (key: string) => string): string =>
  name === 'External spool' ? t('card.externalSpool') : name;
