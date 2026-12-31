// Load, unload and describe the filament of a printer, and look after its material changer.
import { useState } from 'react';
import { Chip } from '@heroui/react';
import { Button, SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { ThermometerIcon } from 'lucide-react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { ColorDot } from '../../shared/ColorDot';
import { slotName } from '../../shared/slotName';
import { ChangerBox } from './ChangerBox';
import { FilamentProblem } from './FilamentProblem';
import { FilamentProgress } from './FilamentProgress';
import { OperateDialog } from './OperateDialog';
import { SingleSpool } from './SingleSpool';
import { SlotActions } from './SlotActions';
import { materialText, remainingText } from './slotText';
import { useOperate } from './useOperate';

export function FilamentDialog({
  view,
  onDone,
  onClose,
  onHeat,
}: {
  view: MachineView;
  onDone: () => unknown;
  onClose: () => void;
  /** Leads to temperatures and extruding; left out where the printer has neither. */
  onHeat?: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const operate = useOperate(view.printerId, onDone);
  const { materials, filament, capabilities } = view;
  // What is in the print head is what people come for, and a single spool needs no choice.
  const [chosen, setChosen] = useState<string | null>(() => {
    const first = materials.find((item) => item.active) ?? (materials.length === 1 ? materials[0] : null);
    return first ? String(first.slot) : null;
  });
  const slot = materials.find((item) => String(item.slot) === chosen);
  return (
    <OperateDialog
      title={t('card.filament')}
      view={view}
      operate={operate}
      onClose={onClose}
      dataCy="printers-filament-dialog"
    >
      <FilamentProblem view={view} operate={operate} />
      <FilamentProgress view={view} />
      {materials.length > 0 ? (
        <>
          <SelectableCardList
            aria-label={t('filament.slots')}
            selectionMode="single"
            items={materials}
            selectedId={chosen}
            onSelectionChange={setChosen}
            getItemId={(item) => String(item.slot)}
            getItemTextValue={(item) => `${slotName(item.name, t)}, ${materialText(item, t)}`}
            getItemDataCy={(item) => `printers-slot-${item.slot}`}
            minCardWidth="11rem"
            // The list's own padding, which holds the focus ring, would set the cards in from the rest.
            className="pr:-mx-1 pr:w-auto"
            renderItem={(item) => (
              <>
                <span className="pr:flex pr:flex-wrap pr:items-center pr:gap-2 pr:font-medium">
                  <ColorDot color={item.color} />
                  {slotName(item.name, t)}
                  {item.active && (
                    <Chip size="sm" color="accent" variant="soft">
                      {t('filament.active')}
                    </Chip>
                  )}
                </span>
                <span className="pr:text-sm pr:text-muted">
                  {[materialText(item, t), remainingText(item, t, language)].filter(Boolean).join(' · ')}
                </span>
              </>
            )}
          />
          {slot ? (
            // A change that is begun belongs to its slot.
            <SlotActions key={slot.slot} view={view} slot={slot} operate={operate} />
          ) : (
            <p className="pr:text-sm pr:text-muted">{t('filament.chooseSlot')}</p>
          )}
          {!capabilities.includes('load') && <p className="pr:text-sm pr:text-muted">{t('filament.twoNozzles')}</p>}
        </>
      ) : (
        <SingleSpool view={view} operate={operate} />
      )}
      {filament.changers.map((changer) => (
        <ChangerBox key={changer.id} view={view} changer={changer} operate={operate} />
      ))}
      {onHeat && (
        <div>
          <Button variant="tertiary" onPress={onHeat} data-cy="printers-filament-heat">
            <ThermometerIcon className="pr:size-4" /> {t('card.machine')}
          </Button>
        </div>
      )}
    </OperateDialog>
  );
}
