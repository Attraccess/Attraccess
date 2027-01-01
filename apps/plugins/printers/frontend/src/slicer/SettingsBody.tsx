// The settings of a file on one printer, in the order they are thought about. The only part of the editor that scrolls.
import { memo } from 'react';
import type { MeshInfo, NozzleProfiles, PlateObject, SliceChoices, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { AllSettings } from './AllSettings';
import { ColorChoices } from './ColorChoices';
import { FilamentChoices } from './FilamentChoices';
import { PlateAndNozzle } from './PlateAndNozzle';
import type { PickSlot } from './plateCheck';
import type { PlateSettings } from './plateSettings';
import { ProcessChoice } from './ProcessChoice';
import { SimpleChoices } from './SimpleChoices';
import type { ChoiceActions } from './useChoiceActions';

/** Not drawn again while a part is dragged: with many profiles that would be most of the work. */
export const SettingsBody = memo(function SettingsBody({
  context,
  profiles,
  settings,
  choices,
  actions,
  overhangs,
  object,
  mesh,
  pick,
  onObject,
}: {
  context: SlicerContext;
  /** Missing while they are read. */
  profiles: NozzleProfiles | undefined;
  settings: PlateSettings;
  /** As they count for this person here. */
  choices: SliceChoices;
  actions: ChoiceActions;
  overhangs: boolean;
  /** The selected part, and its model. */
  object: PlateObject | null;
  mesh: MeshInfo | null;
  pick: PickSlot;
  onObject: (patch: (object: PlateObject) => Partial<PlateObject>) => void;
}) {
  const { t } = usePrinterTranslations();
  const isColored = !!object && !!mesh && context.slots.length > 0;
  return (
    <div className="pr:flex pr:flex-col pr:gap-5">
      <PlateAndNozzle
        context={context}
        settings={settings}
        isDisabled={actions.isChangingNozzle}
        onPlate={actions.plate}
        onNozzle={actions.nozzle}
      />
      <SimpleChoices
        profiles={profiles}
        choices={choices}
        processName={choices.process === null ? null : (settings.process?.name ?? null)}
        overhangs={overhangs}
        onQuality={actions.quality}
        onStrength={actions.strength}
        onSupports={actions.supports}
      />
      {(isColored || settings.used.length > 0) && (
        <section className="pr:flex pr:flex-col pr:gap-3" aria-label={t('slicer.choices.filaments')}>
          <h2 className="pr:text-sm pr:font-medium">{t('slicer.choices.filaments')}</h2>
          {isColored && (
            <ColorChoices
              slots={context.slots}
              filaments={profiles?.filaments}
              pick={pick}
              object={object}
              mesh={mesh}
              onChange={onObject}
            />
          )}
          <FilamentChoices used={settings.used} spool={context.spool} onChange={actions.filament} />
        </section>
      )}
      {context.advanced && profiles && (
        <>
          <ProcessChoice
            profiles={profiles}
            process={choices.process}
            isGone={settings.isProcessGone}
            onChange={actions.process}
          />
          {/* Without a profile there are no values to start from. */}
          {!settings.isProcessGone && (
            <AllSettings
              settings={settings}
              advanced={choices.advanced}
              onChange={actions.option}
              onReset={actions.resetOptions}
            />
          )}
        </>
      )}
    </div>
  );
});
