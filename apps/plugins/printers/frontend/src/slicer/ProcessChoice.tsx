// The printing profile, for people who choose it themselves instead of a quality.
import type { NozzleProfiles, SliceChoices } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { SearchSelect } from '../shared/SearchSelect';

const FROM_QUALITY = 'from-quality';

export function ProcessChoice({
  profiles: { processes },
  process,
  isGone,
  onChange,
}: {
  profiles: NozzleProfiles;
  process: SliceChoices['process'];
  isGone: boolean;
  /** Null: the one of the quality. */
  onChange: (key: string | null) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const options = processes.map(({ key, name, layerHeight }) => ({
    value: key,
    label: name,
    hint:
      layerHeight === null ? undefined : t('slicer.choices.layer', { height: layerHeight.toLocaleString(language) }),
  }));
  return (
    <SearchSelect
      label={t('slicer.choices.process')}
      value={isGone ? null : (process ?? FROM_QUALITY)}
      options={[{ value: FROM_QUALITY, label: t('slicer.choices.fromQuality') }, ...options]}
      onChange={(key) => onChange(key === FROM_QUALITY ? null : key)}
      placeholder={t('slicer.choices.choose')}
      dataCy="printers-slicer-process"
    />
  );
}
