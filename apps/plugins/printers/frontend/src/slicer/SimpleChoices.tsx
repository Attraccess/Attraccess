// The three or four choices everybody makes: quality, strength, supports and material.
import { LabeledSwitch, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { materialFor } from '../../../shared/slicer/materials';
import {
  QUALITIES,
  STRENGTHS,
  type Quality,
  type SliceChoices,
  type SlicerContext,
  type Strength,
} from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';

/** Three cards beside each other also on a phone, and never more columns than cards. */
const THIRD = 'max(5.5rem, calc((100% - 1.1rem) / 3))';

export function SimpleChoices({
  context,
  choices,
  overhangs,
  onChange,
}: {
  context: SlicerContext;
  choices: SliceChoices;
  /** Something on the plate likely needs supports. */
  overhangs: boolean;
  onChange: (patch: Partial<SliceChoices>) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const cards = <T extends string>(
    label: string,
    value: T,
    values: readonly T[],
    text: (item: T) => [string, string],
    select: (item: T) => void,
  ) => (
    <div className="pr:flex pr:flex-col pr:gap-1">
      <span className="pr:text-sm pr:font-medium">{label}</span>
      <SelectableCardList
        aria-label={label}
        selectionMode="single"
        minCardWidth={THIRD}
        selectedId={value}
        items={[...values]}
        getItemId={(item) => item}
        getItemTextValue={(item) => text(item)[0]}
        renderItem={(item) => (
          <>
            <span className="pr:font-medium">{text(item)[0]}</span>
            <span className="pr:text-xs pr:text-muted">{text(item)[1]}</span>
          </>
        )}
        onSelectionChange={(next) => next !== null && select(next as T)}
      />
    </div>
  );
  const layer = (quality: Quality) => {
    const height = context.layerHeights[quality];
    return height === null ? '' : t('slicer.choices.layer', { height: height.toLocaleString(language) });
  };
  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      {cards<Quality>(
        t('slicer.choices.quality'),
        choices.quality,
        QUALITIES,
        (item) => [t(`slicer.quality.${item}`), layer(item)],
        (quality) => onChange({ quality }),
      )}
      {cards<Strength>(
        t('slicer.choices.strength'),
        choices.strength,
        STRENGTHS,
        (item) => [t(`slicer.strength.${item}`), t(`slicer.strengthText.${item}`)],
        (strength) => onChange({ strength }),
      )}
      <LabeledSwitch isSelected={choices.supports} onChange={(supports) => onChange({ supports })}>
        <span>{t('slicer.choices.supports')}</span>
      </LabeledSwitch>
      {overhangs && !choices.supports && <StatusAlert status="warning" title={t('slicer.choices.overhangs')} />}
      {context.slots.length === 0 && context.materials.length > 1 && (
        <ChoiceSelect
          label={t('slicer.choices.material')}
          // The one that is sliced when nothing was chosen: that of the loaded spool.
          value={materialFor(
            choices.material ? null : (context.spool?.type ?? null),
            choices.material,
            context.materials,
          )}
          options={context.materials.map(({ name }) => ({ value: name, label: name }))}
          onChange={(material) => onChange({ material })}
        />
      )}
    </div>
  );
}
