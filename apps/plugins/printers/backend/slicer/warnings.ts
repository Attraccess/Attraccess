// The slicer's warnings in plain words. It names them by codes; one without a text here is shown as its words.
import type { Localized } from '../../shared/slicer/types';

const KNOWN: Record<string, Localized> = {
  bed_temperature_too_high_than_filament: {
    en: 'The plate is warm for this material. In a closed printer, leave the door or lid open.',
    de: 'Die Platte ist für dieses Material warm. Lassen Sie bei einem geschlossenen Drucker Tür oder Deckel offen.',
  },
  not_support_traditional_timelapse: {
    en: 'This print cannot record the usual timelapse.',
    de: 'Dieser Druck kann keinen üblichen Zeitraffer aufnehmen.',
  },
  the_actual_nozzle_hrc_smaller_than_the_required_nozzle_hrc: {
    en: 'This material wears the nozzle. It needs a hardened nozzle.',
    de: 'Dieses Material nutzt die Düse ab. Es braucht eine gehärtete Düse.',
  },
};

export const warningText = (warning: string): Localized => {
  if (KNOWN[warning]) return KNOWN[warning];
  const words = warning.replaceAll('_', ' ');
  return { en: `The slicer warns: ${words}`, de: `Der Slicer warnt: ${words}` };
};
