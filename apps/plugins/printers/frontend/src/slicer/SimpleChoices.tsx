// The choices everybody makes: quality, strength and supports.
import { LabeledSwitch, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  QUALITIES,
  STRENGTHS,
  type NozzleProfiles,
  type Quality,
  type SliceChoices,
  type Strength,
} from '../../../shared/slicer/types';
import { keepsProfileStrength } from '../../../shared/slicer/materials';
import { usePrinterTranslations } from '../i18n';

/** Three cards beside each other also on a phone, and never more columns than cards. */
const THIRD = 'max(5rem, calc((100% - 1.1rem) / 3))';

export function SimpleChoices({
  profiles,
  choices,
  processName,
  overhangs,
  onQuality,
  onStrength,
  onSupports,
}: {
  /** Missing while they are read. */
  profiles: NozzleProfiles | undefined;
  choices: SliceChoices;
  /** The printing profile that stands in for the one of the quality; null also while that is not offered any more. */
  processName: string | null;
  /** Something on the plate likely needs supports. */
  overhangs: boolean;
  onQuality: (quality: Quality) => void;
  onStrength: (strength: Strength) => void;
  onSupports: (supports: boolean) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const cards = <T extends string>(
    label: string,
    value: T | null,
    values: readonly T[],
    text: (item: T) => [string, string],
    select: (item: T) => void,
    note: string | null,
  ) => (
    <div className="pr:flex pr:flex-col pr:gap-1">
      <span className="pr:text-sm pr:font-medium">{label}</span>
      <SelectableCardList
        aria-label={label}
        // Without the list's own padding, which holds the focus ring: the cards end where the fields do.
        className="pr:-mx-1 pr:w-auto"
        selectionMode="single"
        minCardWidth={THIRD}
        selectedId={value}
        items={[...values]}
        getItemId={(item) => item}
        getItemTextValue={(item) => text(item)[0]}
        renderItem={(item) => (
          <>
            <span className="pr:text-sm pr:font-medium">{text(item)[0]}</span>
            <span className="pr:text-xs pr:text-muted">{text(item)[1]}</span>
          </>
        )}
        onSelectionChange={(next) => next !== null && select(next as T)}
      />
      {note && <p className="pr:text-xs pr:text-muted">{note}</p>}
    </div>
  );
  const layer = (quality: Quality) => {
    const height = profiles?.processes.find(({ key }) => key === profiles.qualities[quality])?.layerHeight;
    return height == null ? '' : t('slicer.choices.layer', { height: height.toLocaleString(language) });
  };
  const isFromProfile = keepsProfileStrength(choices);
  return (
    <>
      {cards<Quality>(
        t('slicer.choices.quality'),
        choices.process === null ? choices.quality : null,
        QUALITIES,
        (item) => [t(`slicer.quality.${item}`), layer(item)],
        onQuality,
        processName === null ? null : t('slicer.choices.qualityFrom', { name: processName }),
      )}
      {cards<Strength>(
        t('slicer.choices.strength'),
        isFromProfile ? null : choices.strength,
        STRENGTHS,
        (item) => [t(`slicer.strength.${item}`), t(`slicer.strengthText.${item}`)],
        onStrength,
        isFromProfile ? t('slicer.choices.strengthFrom') : null,
      )}
      <div className="pr:flex pr:flex-col pr:gap-2">
        <LabeledSwitch isSelected={choices.supports} onChange={onSupports}>
          <span>{t('slicer.choices.supports')}</span>
        </LabeledSwitch>
        {overhangs && !choices.supports && <StatusAlert status="warning" title={t('slicer.choices.overhangs')} />}
      </div>
    </>
  );
}
