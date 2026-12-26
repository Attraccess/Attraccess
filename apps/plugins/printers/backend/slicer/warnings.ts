// The slicer's warnings in plain words. It names them by codes; one without a text here is shown as its words.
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

/** Says nothing: OrcaSlicer's own profiles warm the plate above where PLA softens, so every PLA slice has it. */
const IGNORED = new Set(['bed_temperature_too_high_than_filament']);

const warningText = (warning: string): Localized => {
  if (KNOWN[warning]) return KNOWN[warning];
  const words = warning.replaceAll('_', ' ');
  return { en: `The slicer warns: ${words}`, de: `Der Slicer warnt: ${words}` };
};

export const warningTexts = (warnings: readonly string[]): Localized[] =>
  warnings.filter((warning) => !IGNORED.has(warning)).map(warningText);
