// Which material is in which slot, the one in the print head marked.
import { Chip } from '@heroui/react';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { slotName } from '../shared/slotName';
import { FilamentProgress } from './handling/FilamentProgress';
import { materialText, remainingText } from './handling/slotText';

export function LoadedMaterials({ view }: { view: MachineView }) {
  const { t, language } = usePrinterTranslations();
  const loaded = view.materials.filter((slot) => slot.loaded || slot.active);
  if (!view.online) return null;
  return (
    <>
      {loaded.length > 0 && (
        <ul
          aria-label={t('card.materials')}
          className="pr:flex pr:flex-wrap pr:gap-x-4 pr:gap-y-1 pr:text-sm"
          data-cy="printers-materials"
        >
          {loaded.map((slot) => (
            <li key={slot.slot} className="pr:flex pr:items-center pr:gap-2">
              <ColorDot color={slot.color} />
              <span className="pr:text-muted">{slotName(slot.name, t)}</span>
              <span>{[materialText(slot, t), remainingText(slot, t, language)].filter(Boolean).join(' · ')}</span>
              {slot.active && (
                <Chip size="sm" color="accent" variant="soft">
                  {t('filament.active')}
                </Chip>
              )}
            </li>
          ))}
        </ul>
      )}
      <FilamentProgress view={view} />
    </>
  );
}
