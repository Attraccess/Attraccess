// The slicer's warnings in plain words. It gives codes and English sentences; one without a text here is shown as it is.
import type { Localized } from '../../shared/slicer/types';

const KNOWN: Record<string, Localized> = {
  not_support_traditional_timelapse: {
    en: 'This print cannot record the usual timelapse.',
    de: 'Dieser Druck kann keinen üblichen Zeitraffer aufnehmen.',
  },
  the_actual_nozzle_hrc_smaller_than_the_required_nozzle_hrc: {
    en: 'This material wears the nozzle. It needs a hardened nozzle.',
    de: 'Dieses Material nutzt die Düse ab. Es braucht eine gehärtete Düse.',
  },
};

/** Sentences about one object, with its name in the first group. */
const ABOUT_OBJECT: { pattern: RegExp; text: (name: string) => Localized }[] = [
  {
    pattern: /^It seems object (.+) has [^.]+\. Please re-?orient the object or enable support generation/i,
    text: (name) => ({
      en: `Parts of "${name}" hang in the air. Turn it or switch on supports.`,
      de: `Teile von „${name}“ hängen in der Luft. Drehen Sie es oder schalten Sie Stützen ein.`,
    }),
  },
];

/** Says nothing: OrcaSlicer's own profiles warm the plate above where PLA softens, so every PLA slice has it. */
const IGNORED = new Set(['bed_temperature_too_high_than_filament']);

const warningText = (warning: string): Localized => {
  if (KNOWN[warning]) return KNOWN[warning];
  for (const { pattern, text } of ABOUT_OBJECT) {
    const name = pattern.exec(warning)?.[1];
    if (name) return text(name);
  }
  const words = warning.replaceAll('_', ' ');
  return { en: `The slicer warns: ${words}`, de: `Der Slicer warnt: ${words}` };
};

export const warningTexts = (warnings: readonly string[]): Localized[] =>
  warnings.filter((warning) => !IGNORED.has(warning)).map(warningText);
