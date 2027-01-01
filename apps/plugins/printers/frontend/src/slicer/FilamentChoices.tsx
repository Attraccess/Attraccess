// Which filament profile each material on the plate is sliced with.
import type { FilamentSlot } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorDot } from '../shared/ColorDot';
import { SearchSelect } from '../shared/SearchSelect';
import { slotName } from '../shared/slotName';
import type { UsedFilament } from './plateSettings';

export function FilamentChoices({
  used,
  spool,
  onChange,
}: {
  used: UsedFilament[];
  /** What a printer without a changer has loaded. */
  spool: FilamentSlot | null;
  onChange: (place: string, key: string) => void;
}) {
  const { t } = usePrinterTranslations();
  return used.map(({ place, slot, loaded: type, options, filament, gone }) => {
    const loaded = slot ?? spool;
    const label = slot
      ? t('slicer.choices.filamentIn', { slot: slotName(slot.name, t) })
      : t('slicer.choices.filament');
    return (
      <div key={place} className="pr:flex pr:items-start pr:gap-2">
        {loaded?.color && (
          // Beside the field, also with a hint below it.
          <span className="pr:pt-8.5">
            <ColorDot color={loaded.color} />
          </span>
        )}
        <div className="pr:min-w-0 pr:flex-1">
          <SearchSelect
            label={label}
            value={gone ? null : (filament?.key ?? null)}
            options={options.map(({ key, name, type }) => ({ value: key, label: name, hint: type ?? undefined }))}
            onChange={(key) => onChange(place, key)}
            placeholder={t('slicer.choices.choose')}
            // Only without a changer: there the profiles of a slot are those of its material.
            description={
              !slot && type && filament?.type && filament.type.toLowerCase() !== type.toLowerCase()
                ? t('slicer.choices.otherSpool', { loaded: type, chosen: filament.type })
                : undefined
            }
            dataCy={`printers-slicer-filament-${place}`}
          />
        </div>
      </div>
    );
  });
}
